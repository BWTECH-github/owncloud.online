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

namespace Test\Search;

use OC\Search\ResultFilter;
use OCP\IUser;
use OCP\IUserManager;
use OCP\Share\IManager as IShareManager;
use Test\TestCase;

/**
 * Die Filterchips der Suche (Screen 4).
 *
 * Geprueft wird die Zuordnung selbst - welcher Treffer welchen Chip ueberlebt.
 * Sie entscheidet darueber, ob eine Suche etwas verschweigt.
 */
class ResultFilterTest extends TestCase {
	private IUserManager $userManager;
	private IShareManager $shareManager;
	private ResultFilter $filter;

	protected function setUp(): void {
		parent::setUp();
		$this->userManager = $this->createMock(IUserManager::class);
		$this->shareManager = $this->createMock(IShareManager::class);
		$this->filter = new ResultFilter($this->userManager, $this->shareManager);
	}

	/**
	 * Ein Treffer, wie ihn OC\Search\Result\File liefert.
	 */
	private function treffer(array $werte) {
		$ergebnis = new \stdClass();
		$ergebnis->id = $werte['id'] ?? 1;
		$ergebnis->name = $werte['name'] ?? 'datei.txt';
		$ergebnis->path = $werte['path'] ?? '/datei.txt';
		$ergebnis->type = $werte['type'] ?? 'file';
		$ergebnis->mime_type = $werte['mime'] ?? 'text/plain';
		$ergebnis->modified = $werte['modified'] ?? \time();
		$ergebnis->owner = $werte['owner'] ?? 'admin';
		$ergebnis->shared = $werte['shared'] ?? false;
		return $ergebnis;
	}

	private function namen(array $ergebnisse): array {
		return \array_map(static function ($e) {
			return $e->name;
		}, $ergebnisse);
	}

	public function testOhneKriterienBleibtAllesStehen() {
		$treffer = [
			$this->treffer(['name' => 'a.txt']),
			$this->treffer(['name' => 'b.png', 'mime' => 'image/png']),
		];
		$this->assertSame($treffer, $this->filter->apply($treffer, [], 'admin'));
	}

	public function testArtBilder() {
		$treffer = [
			$this->treffer(['name' => 'a.txt']),
			$this->treffer(['name' => 'b.png', 'mime' => 'image/png']),
			$this->treffer(['name' => 'c.jpg', 'mime' => 'image/jpeg']),
		];
		$this->assertSame(
			['b.png', 'c.jpg'],
			$this->namen($this->filter->apply($treffer, ['kind' => 'image'], 'admin'))
		);
	}

	public function testArtOrdner() {
		$treffer = [
			$this->treffer(['name' => 'a.txt']),
			$this->treffer(['name' => 'ordner', 'type' => 'folder', 'mime' => 'httpd/unix-directory']),
		];
		$this->assertSame(
			['ordner'],
			$this->namen($this->filter->apply($treffer, ['kind' => 'folder'], 'admin'))
		);
	}

	/**
	 * Ein Ordner ist weder Dokument noch "Sonstiges" - sonst tauchte er unter
	 * jedem Chip auf, unter dem er nicht hingehoert.
	 */
	public function testOrdnerFaelltNichtUnterSonstiges() {
		$treffer = [
			$this->treffer(['name' => 'ordner', 'type' => 'folder', 'mime' => 'httpd/unix-directory']),
			$this->treffer(['name' => 'archiv.zip', 'mime' => 'application/zip']),
		];
		$this->assertSame(
			['archiv.zip'],
			$this->namen($this->filter->apply($treffer, ['kind' => 'other'], 'admin'))
		);
		$this->assertSame(
			[],
			$this->namen($this->filter->apply(
				[$treffer[0]],
				['kind' => 'document'],
				'admin'
			))
		);
	}

	public function testArtDokumente() {
		$treffer = [
			$this->treffer(['name' => 'a.txt', 'mime' => 'text/plain']),
			$this->treffer(['name' => 'b.pdf', 'mime' => 'application/pdf']),
			$this->treffer(['name' => 'c.docx', 'mime' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
			$this->treffer(['name' => 'd.odt', 'mime' => 'application/vnd.oasis.opendocument.text']),
			$this->treffer(['name' => 'e.png', 'mime' => 'image/png']),
			$this->treffer(['name' => 'f.zip', 'mime' => 'application/zip']),
		];
		$this->assertSame(
			['a.txt', 'b.pdf', 'c.docx', 'd.odt'],
			$this->namen($this->filter->apply($treffer, ['kind' => 'document'], 'admin'))
		);
	}

	public function testArtMedien() {
		$treffer = [
			$this->treffer(['name' => 'a.mp3', 'mime' => 'audio/mpeg']),
			$this->treffer(['name' => 'b.mp4', 'mime' => 'video/mp4']),
			$this->treffer(['name' => 'c.png', 'mime' => 'image/png']),
		];
		$this->assertSame(
			['a.mp3', 'b.mp4'],
			$this->namen($this->filter->apply($treffer, ['kind' => 'media'], 'admin'))
		);
	}

	public function testZeitraum() {
		$jetzt = \time();
		$treffer = [
			$this->treffer(['name' => 'frisch.txt', 'modified' => $jetzt - 3600]),
			$this->treffer(['name' => 'alt.txt', 'modified' => $jetzt - (40 * 86400)]),
		];
		$this->assertSame(
			['frisch.txt'],
			$this->namen($this->filter->apply($treffer, ['days' => 7], 'admin'))
		);
		// Ohne Zeitraum bleiben beide.
		$this->assertCount(2, $this->filter->apply($treffer, ['days' => 0], 'admin'));
	}

	public function testPerson() {
		$treffer = [
			$this->treffer(['name' => 'meine.txt', 'owner' => 'admin']),
			$this->treffer(['name' => 'fremde.txt', 'owner' => 'berta', 'shared' => true]),
		];
		$this->assertSame(
			['fremde.txt'],
			$this->namen($this->filter->apply($treffer, ['person' => 'berta'], 'admin'))
		);
	}

	/**
	 * "Nur Freigaben" meint beide Richtungen: empfangen (steht am Treffer) und
	 * selbst geteilt (steht nur in der Freigabeliste).
	 */
	public function testNurFreigabenBeideRichtungen() {
		$freigabe = $this->createMock(\OCP\Share\IShare::class);
		$freigabe->method('getNodeId')->willReturn(42);
		$this->shareManager->method('getSharesBy')->willReturnCallback(
			static function ($uid, $typ) use ($freigabe) {
				return $typ === \OCP\Share::SHARE_TYPE_USER ? [$freigabe] : [];
			}
		);

		$treffer = [
			$this->treffer(['id' => 7, 'name' => 'privat.txt']),
			$this->treffer(['id' => 8, 'name' => 'empfangen.txt', 'shared' => true]),
			$this->treffer(['id' => 42, 'name' => 'selbst-geteilt.txt']),
		];
		$this->assertSame(
			['empfangen.txt', 'selbst-geteilt.txt'],
			$this->namen($this->filter->apply($treffer, ['sharedOnly' => true], 'admin'))
		);
	}

	/**
	 * Ergebnisse fremder Anbieter (Kontakte, Kalender) tragen weder Mimetyp
	 * noch Pfad. Sobald ein dateibezogener Filter gesetzt ist, gehoeren sie
	 * nicht mehr in die Liste - ungefiltert bleiben sie stehen.
	 */
	public function testFremdeErgebnisse() {
		$fremd = new \stdClass();
		$fremd->id = 99;
		$fremd->name = 'Kontakt';
		$fremd->type = 'contact';

		$treffer = [$fremd, $this->treffer(['name' => 'a.png', 'mime' => 'image/png'])];
		$this->assertCount(2, $this->filter->apply($treffer, [], 'admin'));
		$this->assertSame(
			['a.png'],
			$this->namen($this->filter->apply($treffer, ['kind' => 'image'], 'admin'))
		);
	}

	/**
	 * Beim Blaettern stellt der Browser je Seite eine eigene Anfrage. Der
	 * Puffer haelt die Freigabeliste ueber diese Anfragen hinweg; ohne ihn
	 * wuerde sie jedes Mal neu geladen.
	 */
	public function testFreigabenAusDemPuffer() {
		$speicher = $this->createMock(\OCP\ICache::class);
		// Ordner stehen seit a967c3e989 als Schlüssel im Puffer, nicht als
		// Liste - genau so, wie ownShareIds() sie hineinschreibt.
		$speicher->method('get')->with('admin')->willReturn([
			'ids' => ['42' => true],
			'folders' => ['/Projekte' => true],
		]);
		$fabrik = $this->createMock(\OCP\ICacheFactory::class);
		$fabrik->method('isAvailable')->willReturn(true);
		$fabrik->method('create')->willReturn($speicher);

		// Steht die Liste im Puffer, wird der Freigabeverwalter gar nicht
		// gefragt.
		$this->shareManager->expects($this->never())->method('getSharesBy');

		$filter = new ResultFilter($this->userManager, $this->shareManager, $fabrik);
		$treffer = [
			$this->treffer(['id' => 42, 'name' => 'direkt.txt', 'path' => '/direkt.txt']),
			$this->treffer(['id' => 7, 'name' => 'drin.txt', 'path' => '/Projekte/drin.txt']),
			$this->treffer(['id' => 8, 'name' => 'aussen.txt', 'path' => '/aussen.txt']),
		];
		$this->assertSame(
			['direkt.txt', 'drin.txt'],
			$this->namen($filter->apply($treffer, ['sharedOnly' => true], 'admin'))
		);
	}

	/**
	 * Ein Ordner namens /Projekte darf nicht die Dateien aus /Projekte2
	 * mitziehen.
	 */
	public function testOrdnerPraefixIstGenau() {
		$speicher = $this->createMock(\OCP\ICache::class);
		$speicher->method('get')->willReturn(['ids' => [], 'folders' => ['/Projekte' => true]]);
		$fabrik = $this->createMock(\OCP\ICacheFactory::class);
		$fabrik->method('isAvailable')->willReturn(true);
		$fabrik->method('create')->willReturn($speicher);

		$filter = new ResultFilter($this->userManager, $this->shareManager, $fabrik);
		$treffer = [
			$this->treffer(['id' => 1, 'name' => 'a.txt', 'path' => '/Projekte/a.txt']),
			$this->treffer(['id' => 2, 'name' => 'b.txt', 'path' => '/Projekte2/b.txt']),
		];
		$this->assertSame(
			['a.txt'],
			$this->namen($filter->apply($treffer, ['sharedOnly' => true], 'admin'))
		);
	}

	/**
	 * Der Weg ohne Puffer: die Ordnerliste entsteht wirklich aus den
	 * Freigaben.
	 *
	 * Die beiden Tests darueber schleusen die Liste ueber den Puffer ein und
	 * biegen damit vor der Produktionslogik ab - ownShareIds, relativePath und
	 * das Aufloesen des Knotens liefen dabei nie.
	 */
	public function testOrdnerlisteAusDenFreigaben() {
		$ordnerKnoten = $this->createMock(\OCP\Files\Folder::class);
		$ordnerKnoten->method('getPath')->willReturn('/admin/files/Projekte');

		$ordnerFreigabe = $this->createMock(\OCP\Share\IShare::class);
		$ordnerFreigabe->method('getNodeId')->willReturn(100);
		$ordnerFreigabe->method('getNodeType')->willReturn('folder');
		$ordnerFreigabe->method('getNode')->willReturn($ordnerKnoten);

		$dateiFreigabe = $this->createMock(\OCP\Share\IShare::class);
		$dateiFreigabe->method('getNodeId')->willReturn(200);
		$dateiFreigabe->method('getNodeType')->willReturn('file');
		// Bei einer Dateifreigabe darf der Knoten gar nicht erst geholt werden.
		$dateiFreigabe->expects($this->never())->method('getNode');

		$this->shareManager->method('getSharesBy')->willReturnCallback(
			static function ($uid, $typ) use ($ordnerFreigabe, $dateiFreigabe) {
				if ($typ === \OCP\Share::SHARE_TYPE_USER) {
					return [$ordnerFreigabe];
				}
				if ($typ === \OCP\Share::SHARE_TYPE_LINK) {
					return [$dateiFreigabe];
				}
				return [];
			}
		);

		$treffer = [
			$this->treffer(['id' => 100, 'name' => 'Projekte', 'path' => '/Projekte', 'type' => 'folder', 'mime' => 'httpd/unix-directory']),
			$this->treffer(['id' => 5, 'name' => 'drin.txt', 'path' => '/Projekte/drin.txt']),
			$this->treffer(['id' => 6, 'name' => 'tiefer.txt', 'path' => '/Projekte/2026/tiefer.txt']),
			$this->treffer(['id' => 200, 'name' => 'link.txt', 'path' => '/link.txt']),
			$this->treffer(['id' => 7, 'name' => 'privat.txt', 'path' => '/privat.txt']),
		];
		$this->assertSame(
			['Projekte', 'drin.txt', 'tiefer.txt', 'link.txt'],
			$this->namen($this->filter->apply($treffer, ['sharedOnly' => true], 'admin'))
		);
	}

	/**
	 * Verbund- und Gastfreigaben sind ebenfalls Freigaben. Fehlte ihr Typ,
	 * fiele eine so geteilte Datei unter "nur Freigaben" heraus.
	 */
	public function testVerbundUndGastfreigabenZaehlenMit() {
		$gefragteTypen = [];
		$freigabe = $this->createMock(\OCP\Share\IShare::class);
		$freigabe->method('getNodeId')->willReturn(42);
		$freigabe->method('getNodeType')->willReturn('file');

		$this->shareManager->method('getSharesBy')->willReturnCallback(
			static function ($uid, $typ) use (&$gefragteTypen, $freigabe) {
				$gefragteTypen[] = $typ;
				return $typ === \OCP\Share::SHARE_TYPE_REMOTE ? [$freigabe] : [];
			}
		);

		$treffer = [$this->treffer(['id' => 42, 'name' => 'fern.txt', 'path' => '/fern.txt'])];
		$this->assertSame(
			['fern.txt'],
			$this->namen($this->filter->apply($treffer, ['sharedOnly' => true], 'admin'))
		);
		foreach ([
			\OCP\Share::SHARE_TYPE_USER,
			\OCP\Share::SHARE_TYPE_GROUP,
			\OCP\Share::SHARE_TYPE_LINK,
			\OCP\Share::SHARE_TYPE_GUEST,
			\OCP\Share::SHARE_TYPE_REMOTE,
			\OCP\Share::SHARE_TYPE_REMOTE_GROUP,
		] as $typ) {
			$this->assertContains($typ, $gefragteTypen);
		}
	}

	/**
	 * Ein Anbieter, den es nicht gibt (Verbund abgeschaltet), wirft - und darf
	 * die Suche nicht mitreissen.
	 */
	public function testFehlenderAnbieterBrichtNichtAb() {
		$freigabe = $this->createMock(\OCP\Share\IShare::class);
		$freigabe->method('getNodeId')->willReturn(42);
		$freigabe->method('getNodeType')->willReturn('file');
		$this->shareManager->method('getSharesBy')->willReturnCallback(
			static function ($uid, $typ) use ($freigabe) {
				if ($typ === \OCP\Share::SHARE_TYPE_REMOTE) {
					throw new \Exception('kein Anbieter fuer diesen Typ');
				}
				return $typ === \OCP\Share::SHARE_TYPE_USER ? [$freigabe] : [];
			}
		);

		$treffer = [$this->treffer(['id' => 42, 'name' => 'a.txt', 'path' => '/a.txt'])];
		$this->assertSame(
			['a.txt'],
			$this->namen($this->filter->apply($treffer, ['sharedOnly' => true], 'admin'))
		);
	}

	/**
	 * Was einmal geholt wurde, wird in den Puffer geschrieben.
	 */
	public function testFreigabenWandernInDenPuffer() {
		$speicher = $this->createMock(\OCP\ICache::class);
		$speicher->method('get')->willReturn(null);
		$speicher->expects($this->once())
			->method('set')
			->with(
				'admin',
				$this->callback(static function ($wert) {
					return isset($wert['ids']['42']) && $wert['folders'] === [];
				}),
				30
			);
		$fabrik = $this->createMock(\OCP\ICacheFactory::class);
		$fabrik->method('isAvailable')->willReturn(true);
		$fabrik->method('create')->willReturn($speicher);

		$freigabe = $this->createMock(\OCP\Share\IShare::class);
		$freigabe->method('getNodeId')->willReturn(42);
		$freigabe->method('getNodeType')->willReturn('file');
		$this->shareManager->method('getSharesBy')->willReturnCallback(
			static function ($uid, $typ) use ($freigabe) {
				return $typ === \OCP\Share::SHARE_TYPE_USER ? [$freigabe] : [];
			}
		);

		$filter = new ResultFilter($this->userManager, $this->shareManager, $fabrik);
		$filter->apply(
			[$this->treffer(['id' => 42, 'name' => 'a.txt', 'path' => '/a.txt'])],
			['sharedOnly' => true],
			'admin'
		);
	}

	/**
	 * Ein Knoten ausserhalb des Dateiordners ergibt keinen relativen Pfad -
	 * und damit keinen Ordner in der Liste.
	 */
	public function testFremderPfadWirdNichtUebernommen() {
		$knoten = $this->createMock(\OCP\Files\Folder::class);
		$knoten->method('getPath')->willReturn('/berta/files/Fremd');

		$freigabe = $this->createMock(\OCP\Share\IShare::class);
		$freigabe->method('getNodeId')->willReturn(300);
		$freigabe->method('getNodeType')->willReturn('folder');
		$freigabe->method('getNode')->willReturn($knoten);

		$this->shareManager->method('getSharesBy')->willReturnCallback(
			static function ($uid, $typ) use ($freigabe) {
				return $typ === \OCP\Share::SHARE_TYPE_USER ? [$freigabe] : [];
			}
		);

		$treffer = [$this->treffer(['id' => 9, 'name' => 'x.txt', 'path' => '/Fremd/x.txt'])];
		$this->assertSame(
			[],
			$this->namen($this->filter->apply($treffer, ['sharedOnly' => true], 'admin'))
		);
	}

	public function testPersonenlisteErstAbZweiPersonen() {
		$nurIch = [$this->treffer(['owner' => 'admin'])];
		$this->assertSame([], $this->filter->people($nurIch, 'admin'));
	}

	public function testPersonenlisteZaehltUndSortiert() {
		$berta = $this->createMock(IUser::class);
		$berta->method('getDisplayName')->willReturn('Berta B.');
		$this->userManager->method('get')->willReturnCallback(
			static function ($uid) use ($berta) {
				return $uid === 'berta' ? $berta : null;
			}
		);

		$treffer = [
			$this->treffer(['owner' => 'admin']),
			$this->treffer(['owner' => 'berta']),
			$this->treffer(['owner' => 'berta']),
		];
		$personen = $this->filter->people($treffer, 'admin');

		$this->assertCount(2, $personen);
		// Nach Haeufigkeit, nicht nach Kennung.
		$this->assertSame('berta', $personen[0]['uid']);
		$this->assertSame('Berta B.', $personen[0]['name']);
		$this->assertSame(2, $personen[0]['count']);
		$this->assertFalse($personen[0]['self']);
		$this->assertSame('admin', $personen[1]['uid']);
		$this->assertTrue($personen[1]['self']);
		// Ohne Benutzerobjekt bleibt die Kennung stehen - besser als leer.
		$this->assertSame('admin', $personen[1]['name']);
	}
}
