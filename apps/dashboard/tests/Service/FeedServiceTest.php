<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 */

namespace OCA\Dashboard\Tests\Service;

use OC\Files\Storage\Temporary;
use OCA\Dashboard\Service\FeedService;
use OCA\Dashboard\Service\UsageService;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\StorageNotAvailableException;
use OCP\ITagManager;
use OCP\ITags;
use OCP\IUserManager;
use OCP\Share\IManager as IShareManager;

/**
 * „Zuletzt verwendet“ und „Angeheftet“ der Startseite (Audit 05.12.2026):
 * Gemerkte Zugriffe und Favoriten werden aus einer Abfrage eingeordnet;
 * getById läuft nur noch für Dateien anderer Speicher (Freigaben, externe
 * Speicher), bei „Zuletzt verwendet“ nur, bis die Liste voll ist. Das
 * Ergebnis bleibt dasselbe wie vorher, als jede gemerkte Kennung über
 * getById aufgelöst wurde.
 *
 * Der Dateicache ist echt (zwei Temporary-Speicher: Heimspeicher und ein
 * fremder Speicher), der Benutzerordner eine Attrappe, deren getById wie der
 * Kern auflöst: Heimspeicher unter files/ und sichtbare Dateien des fremden
 * Speichers, sonst nichts.
 *
 * @group DB
 */
class FeedServiceTest extends \Test\TestCase {
	private const USER = 'feedtest';
	private const ROOT = '/feedtest/files';

	/** @var Temporary[] */
	private array $storages = [];
	private Temporary $home;
	private Temporary $other;
	/** @var array<int, string> sichtbare Dateien des fremden Speichers: Kennung => Pfad beim Betrachter */
	private array $visibleElsewhere = [];
	/** @var int[] Dateien, deren Speicher nicht antwortet */
	private array $unavailable = [];
	/** @var int[] Kennungen, nach denen getById gefragt wurde */
	private array $getByIdCalls = [];
	/** @var array<int, int> */
	private array $access = [];
	/** @var int[] */
	private array $favorites = [];
	/** Kennung des Benutzerordners (files) im Heimspeicher */
	private int $rootId = 0;

	protected function setUp(): void {
		parent::setUp();
		$this->freshStorages();
	}

	protected function tearDown(): void {
		foreach ($this->storages as $storage) {
			$storage->getCache()->clear();
			$storage->cleanUp();
		}
		$this->storages = [];
		parent::tearDown();
	}

	private function freshStorages(): void {
		foreach ($this->storages as $storage) {
			$storage->getCache()->clear();
			$storage->cleanUp();
		}
		$this->home = new Temporary([]);
		$this->other = new Temporary([]);
		$this->storages = [$this->home, $this->other];
		$this->visibleElsewhere = [];
		$this->getByIdCalls = [];
		$this->access = [];
		$this->favorites = [];
		$this->rootId = $this->put($this->home, 'files', 1, 'httpd/unix-directory');
	}

	private function put(Temporary $storage, string $path, int $mtime, string $mime = 'text/plain'): int {
		return (int)$storage->getCache()->put($path, ['size' => 42, 'mtime' => $mtime, 'mimetype' => $mime]);
	}

	private function service(): FeedService {
		$userFolder = $this->createMock(Folder::class);
		$userFolder->method('getStorage')->willReturn($this->home);
		$userFolder->method('getPath')->willReturn(self::ROOT);
		$userFolder->method('getRelativePath')->willReturnCallback(static function (string $path): ?string {
			if ($path === self::ROOT) {
				return '/';
			}
			return \str_starts_with($path, self::ROOT . '/') ? \substr($path, \strlen(self::ROOT)) : null;
		});
		$userFolder->method('getById')->willReturnCallback(function (int $id): array {
			$this->getByIdCalls[] = $id;
			if (\in_array($id, $this->unavailable, true)) {
				throw new StorageNotAvailableException();
			}
			return $this->resolve($id);
		});

		$rootFolder = $this->createMock(IRootFolder::class);
		$rootFolder->method('getUserFolder')->with(self::USER)->willReturn($userFolder);

		$usage = $this->createMock(UsageService::class);
		$usage->method('zeiten')->willReturnCallback(fn (): array => $this->access);

		$tags = $this->createMock(ITags::class);
		$tags->method('getFavorites')->willReturnCallback(fn (): array => $this->favorites);
		$tagManager = $this->createMock(ITagManager::class);
		$tagManager->method('load')->willReturn($tags);

		return new FeedService(
			$rootFolder,
			\OC::$server->getDatabaseConnection(),
			$tagManager,
			$this->createMock(IShareManager::class),
			$usage,
			$this->createMock(IUserManager::class)
		);
	}

	/**
	 * Wie Folder::getById im Kern: Heimspeicher nur unter files/, der fremde
	 * Speicher nur, soweit für den Betrachter eingehängt.
	 *
	 * @return array<int, File|Folder>
	 */
	private function resolve(int $id): array {
		$row = $this->row($id);
		if ($row === null) {
			return [];
		}
		if ($row['storage'] === $this->home->getCache()->getNumericStorageId()) {
			$path = $row['path'];
			if ($path !== 'files' && !\str_starts_with($path, 'files/')) {
				return [];
			}
			return [$this->node($row, '/feedtest/' . $path)];
		}
		if ($row['storage'] === $this->other->getCache()->getNumericStorageId()
			&& isset($this->visibleElsewhere[$id])
		) {
			return [$this->node($row, self::ROOT . '/' . $this->visibleElsewhere[$id])];
		}
		return [];
	}

	/**
	 * Die Zeile direkt aus oc_filecache. Cache::get() taugt dafür nicht: Es
	 * sucht die Kennung auf jedem Speicher und trägt danach den eigenen
	 * Speicher ein.
	 *
	 * @return array{fileid: int, storage: int, path: string, mimetype: string, size: int, mtime: int}|null
	 */
	private function row(int $id): ?array {
		$query = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$query->select(['fileid', 'storage', 'path', 'mimetype', 'size', 'mtime'])
			->from('filecache')
			->where($query->expr()->eq('fileid', $query->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
		$result = $query->execute();
		$row = $result->fetchAssociative();
		$result->free();
		if (!$row) {
			return null;
		}
		return [
			'fileid' => (int)$row['fileid'],
			'storage' => (int)$row['storage'],
			'path' => (string)$row['path'],
			'mimetype' => (string)\OC::$server->getMimeTypeLoader()->getMimetypeById((int)$row['mimetype']),
			'size' => (int)$row['size'],
			'mtime' => (int)$row['mtime'],
		];
	}

	private function node(array $row, string $fullPath) {
		$folder = $row['mimetype'] === 'httpd/unix-directory';
		$node = $this->createMock($folder ? Folder::class : File::class);
		$node->method('getId')->willReturn($row['fileid']);
		$node->method('getName')->willReturn(\basename($fullPath));
		$node->method('getPath')->willReturn($fullPath);
		$node->method('getMimetype')->willReturn($row['mimetype']);
		$node->method('getSize')->willReturn($row['size']);
		$node->method('getMTime')->willReturn($row['mtime']);
		$node->method('getType')->willReturn($folder ? FileInfo::TYPE_FOLDER : FileInfo::TYPE_FILE);
		return $node;
	}

	/**
	 * Der Weg vor dem Audit: jede gemerkte Kennung, die nicht schon in der
	 * Liste nach Änderungszeit steht, über getById holen, dann sortieren.
	 */
	private function previousUsed(array $changed, int $limit): array {
		$entries = \array_map(static function (array $e): array {
			unset($e['used']);
			return $e;
		}, $changed);
		$missing = \array_values(\array_diff(\array_keys($this->access), \array_column($entries, 'id')));
		foreach ($missing as $id) {
			$node = $this->resolve((int)$id)[0] ?? null;
			if (!$node instanceof File) {
				continue;
			}
			$path = \ltrim((string)\substr($node->getPath(), \strlen(self::ROOT)), '/');
			if ($path === '') {
				continue;
			}
			$entries[] = [
				'id'    => (int)$node->getId(),
				'name'  => (string)$node->getName(),
				'path'  => $path,
				'dir'   => '/' . \ltrim(\dirname($path) === '.' ? '' : \dirname($path), '/'),
				'mime'  => (string)$node->getMimetype(),
				'size'  => (int)$node->getSize(),
				'mtime' => (int)$node->getMTime(),
			];
		}
		foreach ($entries as &$entry) {
			$entry['used'] = \max($entry['mtime'], $this->access[$entry['id']] ?? 0);
		}
		unset($entry);
		\usort($entries, static fn (array $a, array $b): int => $b['used'] <=> $a['used']);
		return \array_slice($entries, 0, $limit);
	}

	/** Zugriffe wie UsageService::merken sie ablegt: jüngster zuerst. */
	private function remember(array $access): void {
		\arsort($access);
		$this->access = $access;
	}

	public function testRecentUsesTheRowsAndAsksGetByIdOnlyForOtherStorages(): void {
		$newest = [
			$this->put($this->home, 'files/n1.txt', 900),
			$this->put($this->home, 'files/n2.txt', 800),
			$this->put($this->home, 'files/n3.txt', 700),
		];
		$old = $this->put($this->home, 'files/Projekte/old.txt', 100);
		$folder = $this->put($this->home, 'files/Projekte', 100, 'httpd/unix-directory');
		$trashed = $this->put($this->home, 'files_trashbin/files/gone.txt.d1', 100);
		$shared = $this->put($this->other, 'Plan.docx', 200);
		$revoked = $this->put($this->other, 'Alt.docx', 200);
		$this->visibleElsewhere[$shared] = 'Shared/Plan.docx';
		$this->remember([
			$old => 1000, $folder => 990, $trashed => 980, 999999999 => 970,
			$shared => 960, $revoked => 950,
		]);

		$result = $this->service()->getRecentLists(self::USER, 3);

		$this->assertSame($newest, \array_column($result['changed'], 'id'));
		$this->assertSame([$old, $shared, $newest[0]], \array_column($result['used'], 'id'));
		$this->assertSame(
			['id' => $old, 'name' => 'old.txt', 'path' => 'Projekte/old.txt', 'dir' => '/Projekte',
				'mime' => 'text/plain', 'size' => 42, 'mtime' => 100, 'used' => 1000],
			$result['used'][0]
		);
		$this->assertSame('Shared/Plan.docx', $result['used'][1]['path']);
		$this->assertSame(960, $result['used'][1]['used']);
		// Heimdatei, Ordner, Papierkorb und Gelöschtes gingen nicht über getById.
		$this->assertSame([$shared, $revoked], $this->getByIdCalls);
	}

	public function testRecentStopsResolvingOtherStoragesWhenTheListIsFull(): void {
		$ids = [];
		for ($i = 0; $i < 30; $i++) {
			$ids[$i] = $this->put($this->other, "f$i.txt", 10);
			$this->visibleElsewhere[$ids[$i]] = "Shared/f$i.txt";
		}
		// Der jüngste Zugriff gilt einer entzogenen Freigabe: übersprungen.
		unset($this->visibleElsewhere[$ids[0]]);
		$access = [];
		foreach ($ids as $i => $id) {
			$access[$id] = 5000 - $i;
		}
		$this->remember($access);

		$result = $this->service()->getRecentLists(self::USER, 4);

		$this->assertSame([$ids[1], $ids[2], $ids[3], $ids[4]], \array_column($result['used'], 'id'));
		$this->assertSame([$ids[0], $ids[1], $ids[2], $ids[3], $ids[4]], $this->getByIdCalls);
	}

	public function testRecentKeepsAChangeOnAnotherStorageAheadOfAnOlderAccess(): void {
		// Vor langer Zeit geöffnet, seither von jemand anderem geändert: Die
		// Änderungszeit aus der Zeile zählt wie vorher die des Knotens.
		$changedByOthers = $this->put($this->other, 'Team.xlsx', 7000);
		$this->visibleElsewhere[$changedByOthers] = 'Team/Team.xlsx';
		$recent = $this->put($this->home, 'files/a.txt', 10);
		$filler = $this->put($this->home, 'files/b.txt', 20);
		$this->remember([$recent => 6000, $changedByOthers => 100]);

		$result = $this->service()->getRecentLists(self::USER, 1);

		$this->assertSame([$changedByOthers], \array_column($result['used'], 'id'));
		$this->assertSame(7000, $result['used'][0]['used']);
		$this->assertSame([$filler], \array_column($result['changed'], 'id'));
	}

	public function testRecentWithoutAccessesIsTheListByModificationTime(): void {
		$a = $this->put($this->home, 'files/a.txt', 10);
		$b = $this->put($this->home, 'files/b.txt', 20);

		$result = $this->service()->getRecentLists(self::USER, 4);

		$this->assertSame([$b, $a], \array_column($result['used'], 'id'));
		$this->assertSame($result['changed'], $result['used']);
		$this->assertSame([], $this->getByIdCalls);
	}

	/**
	 * Zufällige Bestände (auch gleiche Zeitpunkte): dasselbe Ergebnis wie der
	 * Weg über getById für jede gemerkte Kennung, mit weniger getById.
	 */
	public function testRecentMatchesResolvingEveryAccessById(): void {
		for ($seed = 1; $seed <= 25; $seed++) {
			$this->freshStorages();
			\mt_srand($seed);
			$known = [];
			for ($i = 0, $n = \mt_rand(0, 15); $i < $n; $i++) {
				$known[] = $this->put($this->home, "files/d$i/h$i.txt", \mt_rand(1, 40) * 10);
			}
			for ($i = 0, $n = \mt_rand(0, 3); $i < $n; $i++) {
				$known[] = $this->put($this->home, "files/ordner$i", \mt_rand(1, 40) * 10, 'httpd/unix-directory');
			}
			for ($i = 0, $n = \mt_rand(0, 4); $i < $n; $i++) {
				$known[] = $this->put($this->home, "files_trashbin/files/t$i.txt.d$i", \mt_rand(1, 40) * 10);
			}
			for ($i = 0, $n = \mt_rand(0, 15); $i < $n; $i++) {
				$id = $this->put($this->other, "o$i.txt", \mt_rand(1, 40) * 10);
				$known[] = $id;
				if (\mt_rand(0, 3) > 0) {
					$this->visibleElsewhere[$id] = "Shared/o$i.txt";
				}
			}
			$known[] = 999999990 + $seed;
			$access = [];
			foreach ($known as $id) {
				if (\mt_rand(0, 2) > 0) {
					$access[$id] = \mt_rand(1, 40) * 10;
				}
			}
			$this->remember($access);
			$limit = \mt_rand(1, 12);

			$result = $this->service()->getRecentLists(self::USER, $limit);
			$calls = \count($this->getByIdCalls);
			$previous = $this->previousUsed($result['changed'], $limit);

			$this->assertSame($previous, $result['used'], "Bestand $seed");
			$missing = \count(\array_diff(\array_keys($this->access), \array_column($result['changed'], 'id')));
			$this->assertLessThanOrEqual($missing, $calls, "Bestand $seed");
		}
		// Feste Saat nur für diese Bestände, danach wieder zufällig.
		\mt_srand();
	}

	public function testPinnedSkipsTrashedAndDeletedFavoritesWithoutGetById(): void {
		$home = $this->put($this->home, 'files/Angebot.pdf', 100, 'application/pdf');
		$trashed = $this->put($this->home, 'files_trashbin/files/Alt.pdf.d1', 100, 'application/pdf');
		$version = $this->put($this->home, 'files_versions/Angebot.pdf.v1', 100, 'application/pdf');
		$shared = $this->put($this->other, 'Team', 100, 'httpd/unix-directory');
		$revoked = $this->put($this->other, 'Weg.pdf', 100, 'application/pdf');
		$this->visibleElsewhere[$shared] = 'Team';
		// Der Benutzerordner selbst geht wie bisher über getById.
		$this->favorites = [$trashed, 999999999, $home, $version, $revoked, $shared, $this->rootId];

		$pinned = $this->service()->getPinned(self::USER, 8);

		$this->assertSame([$home, $shared, $this->rootId], \array_column($pinned, 'id'));
		$this->assertSame('Angebot.pdf', $pinned[0]['path']);
		$this->assertFalse($pinned[0]['folder']);
		$this->assertSame('Team', $pinned[1]['path']);
		$this->assertTrue($pinned[1]['folder']);
		$this->assertSame('', $pinned[2]['path']);
		$this->assertSame([$revoked, $shared, $this->rootId], $this->getByIdCalls);
	}

	public function testPinnedRespectsTheLimit(): void {
		$a = $this->put($this->home, 'files/a.txt', 1);
		$b = $this->put($this->home, 'files/b.txt', 2);
		$shared = $this->put($this->other, 'c.txt', 3);
		$this->visibleElsewhere[$shared] = 'Shared/c.txt';
		$this->favorites = [$a, $b, $shared];

		$this->assertSame([$a, $b], \array_column($this->service()->getPinned(self::USER, 2), 'id'));
		$this->assertSame([], $this->getByIdCalls);
	}

	/**
	 * Ein Favorit auf einem Speicher, der gerade nicht antwortet, fehlt so lange.
	 * Ohne ihn gibt es die Startseite, mit ihm gab es nur eine Fehlerseite.
	 */
	public function testPinnedSkipsAFavoriteWhoseStorageDoesNotRespond(): void {
		$home = $this->put($this->home, 'files/a.txt', 1);
		$down = $this->put($this->other, 'b.txt', 2);
		$shared = $this->put($this->other, 'c.txt', 3);
		$this->visibleElsewhere[$shared] = 'Shared/c.txt';
		$this->unavailable = [$down];
		$this->favorites = [$down, $home, $shared];

		$this->assertSame([$home, $shared], \array_column($this->service()->getPinned(self::USER, 8), 'id'));
	}
}
