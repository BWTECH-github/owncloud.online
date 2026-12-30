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

namespace OCA\DAV\Tests\unit\Files;

use OCA\DAV\Files\FilesHome;
use OCA\DAV\Files\RootCollection;
use OCP\IUser;
use OCP\IUserSession;
use Sabre\DAV\Exception\Forbidden;
use Sabre\DAV\SimpleCollection;
use Sabre\DAVACL\PrincipalBackend\BackendInterface;
use Test\TestCase;

class RootCollectionTest extends TestCase {
	/** @var RootCollection */
	private $root;

	protected function setUp(): void {
		parent::setUp();

		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('alice');
		$session = $this->createMock(IUserSession::class);
		$session->method('getUser')->willReturn($user);
		$this->overwriteService('UserSession', $session);

		$principals = $this->createMock(BackendInterface::class);
		$principals->method('getPrincipalByPath')->willReturnCallback(function ($path) {
			return ['uri' => $path];
		});
		$this->root = new RootCollection($principals, 'principals/users');
	}

	protected function tearDown(): void {
		$this->restoreService('UserSession');
		parent::tearDown();
	}

	public function testOtherAccountAfterOwn(): void {
		$own = $this->root->getChild('alice');
		$other = $this->root->getChild('bob');

		$this->assertInstanceOf(FilesHome::class, $own);
		$this->assertInstanceOf(SimpleCollection::class, $other);
		$this->assertSame('bob', $other->getName());
		$this->assertSame([], $other->getChildren());
		// Hierher führt ein MOVE oder COPY zu einem anderen Konto
		$this->expectException(Forbidden::class);
		$other->createFile('a.txt', 'content');
	}

	public function testOwnAfterOtherAccount(): void {
		$other = $this->root->getChild('bob');

		$this->assertInstanceOf(SimpleCollection::class, $other);
		$this->assertInstanceOf(FilesHome::class, $this->root->getChild('alice'));
	}

	public function testResolvesEachNameOnce(): void {
		foreach (['alice', 'bob'] as $name) {
			$this->assertSame($this->root->getChild($name), $this->root->getChild($name));
		}
	}
}
