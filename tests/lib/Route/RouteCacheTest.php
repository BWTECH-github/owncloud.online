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
 *
 */

namespace Test\Route;

use OC\Route\RouteCache;
use OCP\IConfig;
use Symfony\Component\Routing\Generator\CompiledUrlGenerator;
use Symfony\Component\Routing\Generator\UrlGenerator;
use Symfony\Component\Routing\Matcher\CompiledUrlMatcher;
use Symfony\Component\Routing\Matcher\UrlMatcher;
use Symfony\Component\Routing\RequestContext;
use Symfony\Component\Routing\Route;
use Symfony\Component\Routing\RouteCollection;

class RouteCacheTest extends \Test\TestCase {
	private const SIGNATURE = '0123456789abcdef0123456789abcdef';

	/** @var string */
	private $dataDir;

	protected function setUp(): void {
		parent::setUp();
		$this->dataDir = \rtrim(\OC::$server->getTempManager()->getTemporaryFolder(), '/');
	}

	private function cache(string $secret = 'secret of this instance'): RouteCache {
		$values = ['datadirectory' => $this->dataDir, 'secret' => $secret];
		$config = $this->createMock(IConfig::class);
		$config->method('getSystemValue')->willReturnCallback(static function ($key, $default = '') use ($values) {
			return $values[$key] ?? $default;
		});
		return new RouteCache($config);
	}

	/**
	 * @return array{0: RouteCollection, 1: RouteCollection[]}
	 */
	private function routes(): array {
		$core = new RouteCollection();
		$core->add('core.login.show', (new Route('/login', ['caller' => ['core', 'LoginController', 'show']]))->setMethods(['GET']));
		$core->add('core.login.try', (new Route('/login', ['caller' => ['core', 'LoginController', 'try']]))->setMethods(['POST']));
		$core->add('core.legacy', new Route('/core/{path}', ['file' => 'core/legacy.php'], ['path' => '.+']));
		$files = new RouteCollection();
		$files->add('files.view.show', new Route('/apps/files/{fileId}', ['fileId' => 0, 'ratio' => 1.0, 'note' => 'Größe'], ['fileId' => '\d+']));
		$files->add('files.closure', new Route('/apps/files/closure', ['action' => static function () {
		}]));

		$root = new RouteCollection();
		$root->addCollection($core);
		$root->addCollection($files);
		return [$root, ['root' => $core, 'files' => $files]];
	}

	private function storedFile(string $signature = self::SIGNATURE): string {
		return $this->dataDir . '/route-cache/routes-' . $signature . '.json';
	}

	private function store(): void {
		[$root, $collections] = $this->routes();
		$this->cache()->store(self::SIGNATURE, $root, $collections);
		$this->assertFileExists($this->storedFile());
	}

	public function testStoredRoutesMatchAndGenerateLikeTheOriginals(): void {
		$this->store();
		$data = $this->cache()->load(self::SIGNATURE);
		[$root] = $this->routes();

		foreach ([['GET', '/login'], ['POST', '/login'], ['GET', '/core/a/b.php'], ['GET', '/apps/files/42'], ['GET', '/apps/files']] as [$method, $url]) {
			$context = new RequestContext('', $method);
			$expected = (new UrlMatcher($root, $context))->match($url);
			$actual = (new CompiledUrlMatcher($data['matcher'], $context))->match($url);
			\ksort($expected);
			\ksort($actual);
			$this->assertSame($expected, $actual, "$method $url");
		}
		$context = new RequestContext('/cloud');
		foreach ([['core.login.show', []], ['core.legacy', ['path' => 'a/b c']], ['files.view.show', ['fileId' => 42]]] as [$name, $parameters]) {
			$this->assertSame(
				(new UrlGenerator($root, $context))->generate($name, $parameters),
				(new CompiledUrlGenerator($data['generator'], $context))->generate($name, $parameters),
				$name
			);
		}
		$this->assertSame(RouteCache::OWNER_CORE, $data['routeApps']['core.login.show']);
		$this->assertSame('files', $data['routeApps']['files.closure']);
		// a closure cannot be stored, the router fetches it from the app again
		$match = (new CompiledUrlMatcher($data['matcher'], new RequestContext()))->match('/apps/files/closure');
		$this->assertArrayNotHasKey('action', $match);
	}

	/**
	 * The real route table must be representable, otherwise the cache would
	 * never be written and every request would build all routes. PHP includes a
	 * route file only once per process, and another test may have been first.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testRoutesOfTheServerCanBeStored(): void {
		// The router of the server, because \OCP\API::register() adds its routes there.
		$router = \OC::$server->getRouter();
		$router->loadRoutes();
		// Not invokePrivate(): PHP 8.5 reports a deprecation there, and any output fails a test in its own process.
		$root = (new \ReflectionProperty($router, 'root'))->getValue($router);
		$collections = (new \ReflectionProperty($router, 'collections'))->getValue($router);
		$this->assertGreaterThan(100, $root->count());

		$this->cache()->store(self::SIGNATURE, $root, $collections);

		$data = $this->cache()->load(self::SIGNATURE);
		$this->assertIsArray($data);
		$this->assertCount($root->count(), $data['generator']);
	}

	/**
	 * Up to 11.1.4 the tables were PHP code that was loaded with include.
	 */
	public function testPhpFilesAreNeitherLoadedNorKept(): void {
		$marker = $this->dataDir . '/executed';
		$old = [self::SIGNATURE, 'fedcba9876543210fedcba9876543210'];
		\mkdir($this->dataDir . '/route-cache');
		foreach ($old as $signature) {
			\file_put_contents(
				$this->dataDir . '/route-cache/routes-' . $signature . '.php',
				'<?php \touch(' . \var_export($marker, true) . '); return ["matcher" => [], "generator" => [], "routeApps" => []];'
			);
		}

		$this->assertNull($this->cache()->load(self::SIGNATURE));
		$this->assertFileDoesNotExist($marker);

		$this->store();
		$this->assertSame(['routes-' . self::SIGNATURE . '.json'], \array_values(\array_diff(\scandir($this->dataDir . '/route-cache'), ['.', '..'])));
		$this->assertIsArray(\json_decode(\file_get_contents($this->storedFile()), true));
	}

	public static function changedFiles(): array {
		$at = static function (string $content, int $position): string {
			$content[$position] = $content[$position] === 'a' ? 'b' : 'a';
			return $content;
		};
		return [
			'another file is included' => [static function (string $content): string {
				return \str_replace('core/legacy.php', 'data/user/x.php', $content);
			}],
			'checksum changed' => [static function (string $content) use ($at): string {
				return $at($content, 8);
			}],
			'last byte of the routes changed' => [static function (string $content) use ($at): string {
				return $at($content, \strlen($content) - 4);
			}],
			'cut off' => [static function (string $content): string {
				return \substr($content, 0, -200);
			}],
			'cut off within the checksum' => [static function (string $content): string {
				return \substr($content, 0, 20);
			}],
			'empty' => [static function (): string {
				return '';
			}],
			'without a checksum' => [static function (string $content): string {
				return '{"mac":"","routes":' . \substr($content, 83);
			}],
		];
	}

	/**
	 * @dataProvider changedFiles
	 */
	public function testChangedFileIsNotUsed(callable $change): void {
		$this->store();
		$content = \file_get_contents($this->storedFile());
		$changed = $change($content);
		$this->assertNotSame($content, $changed);
		\file_put_contents($this->storedFile(), $changed);

		$this->assertNull($this->cache()->load(self::SIGNATURE));

		\file_put_contents($this->storedFile(), $content);
		$this->assertIsArray($this->cache()->load(self::SIGNATURE));
	}

	/**
	 * The signature stands for the apps an account may see. The file of another
	 * combination must not be passed off as its own.
	 */
	public function testFileOfAnotherSignatureIsNotUsed(): void {
		$this->store();
		$other = 'fedcba9876543210fedcba9876543210';
		\copy($this->storedFile(), $this->storedFile($other));

		$this->assertNull($this->cache()->load($other));
	}

	public function testFileOfAnotherInstanceIsNotUsed(): void {
		$this->store();

		$this->assertNull($this->cache('secret of another instance')->load(self::SIGNATURE));
	}

	public function testNeedsTheSecretOfTheInstance(): void {
		$this->assertTrue($this->cache()->isUsable());
		$this->assertFalse($this->cache('')->isUsable());
	}

	public function testRouteWithAnObjectIsNotStored(): void {
		[$root, $collections] = $this->routes();
		$root->add('object', new Route('/object', ['nested' => ['value' => new \stdClass()]]));

		$this->cache()->store(self::SIGNATURE, $root, $collections);

		$this->assertFileDoesNotExist($this->storedFile());
	}
}
