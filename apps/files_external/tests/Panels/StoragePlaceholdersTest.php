<?php
/**
 * @author BW-Tech GmbH
 *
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

namespace OCA\Files_External\Tests\Panels;

use OCA\Files_External\Panels\StoragePlaceholders;
use OCP\Files\External\Auth\AuthMechanism;
use OCP\Files\External\Backend\Backend;
use OCP\Files\External\DefinitionParameter;
use OCP\Files\External\IStorageConfig;
use OCP\IL10N;

/**
 * Die Platzhalter müssen dieselben Felder tragen wie die Zeilen, die
 * js/settings.js (writeParameterInput) später baut - sonst stimmt die Höhe
 * nicht und die Seite springt doch.
 */
class StoragePlaceholdersTest extends \Test\TestCase {
	/** @var IL10N */
	private $l10n;

	public function setUp(): void {
		parent::setUp();
		$this->l10n = $this->createMock(IL10N::class);
		$this->l10n->method('t')->willReturnCallback(function ($text) {
			return $text;
		});
	}

	private function storage() {
		$backend = $this->createMock(Backend::class);
		$backend->method('getText')->willReturn('Windows Network Drive');
		$backend->method('getParameters')->willReturn([
			'host' => new DefinitionParameter('host', 'Host'),
			'root' => (new DefinitionParameter('root', 'Remote subfolder'))
				->setFlag(DefinitionParameter::FLAG_OPTIONAL),
			'secure' => (new DefinitionParameter('secure', 'Secure https://'))
				->setType(DefinitionParameter::VALUE_BOOLEAN),
			'token' => (new DefinitionParameter('token', 'Token'))
				->setType(DefinitionParameter::VALUE_HIDDEN),
			'acl' => new DefinitionParameter('acl', 'Permission manager (nullPermissionManager or ocLdapPermissionManager)'),
		]);
		$auth = $this->createMock(AuthMechanism::class);
		$auth->method('getText')->willReturn('Username and password');
		$auth->method('getParameters')->willReturn([
			'user' => (new DefinitionParameter('user', 'Username'))
				->setFlag(DefinitionParameter::FLAG_USER_PROVIDED),
			'password' => (new DefinitionParameter('password', 'Password'))
				->setType(DefinitionParameter::VALUE_PASSWORD)
				->setFlag(DefinitionParameter::FLAG_USER_PROVIDED),
		]);
		$storage = $this->createMock(IStorageConfig::class);
		$storage->method('getBackend')->willReturn($backend);
		$storage->method('getAuthMechanism')->willReturn($auth);
		return $storage;
	}

	public function testAdminRowsWithoutUserProvidedFields() {
		$rows = StoragePlaceholders::rows(
			[$this->storage(), $this->storage()],
			StoragePlaceholders::SOURCE_CHANGEABLE,
			false,
			$this->l10n
		);

		$this->assertCount(2, $rows);
		$this->assertSame('changeable', $rows[0]['source']);
		$this->assertSame('Windows Network Drive', $rows[0]['backend']);
		$this->assertNull($rows[0]['authText']);
		$this->assertSame([
			['type' => 'text', 'label' => 'Host', 'wide' => false],
			['type' => 'text', 'label' => 'Remote subfolder (optional)', 'wide' => false],
			['type' => 'checkbox', 'label' => 'Secure https://', 'wide' => false],
			['type' => 'text', 'label' => 'Permission manager (nullPermissionManager or ocLdapPermissionManager)', 'wide' => true],
		], $rows[0]['fields']);
	}

	public function testPersonalOwnRowsIncludeUserProvidedFields() {
		$rows = StoragePlaceholders::rows(
			[$this->storage()],
			StoragePlaceholders::SOURCE_CHANGEABLE,
			true,
			$this->l10n
		);

		$this->assertSame(
			['Host', 'Remote subfolder (optional)', 'Secure https://',
				'Permission manager (nullPermissionManager or ocLdapPermissionManager)', 'Username', 'Password'],
			\array_column($rows[0]['fields'], 'label')
		);
	}

	public function testUserGlobalRowsShowOnlyUserProvidedFieldsAndAuthAsText() {
		$rows = StoragePlaceholders::rows(
			[$this->storage()],
			StoragePlaceholders::SOURCE_USERGLOBAL,
			true,
			$this->l10n
		);

		$this->assertSame('userglobal', $rows[0]['source']);
		$this->assertSame('Username and password', $rows[0]['authText']);
		$this->assertSame(['Username', 'Password'], \array_column($rows[0]['fields'], 'label'));
	}

	public function testNoStoragesNoRows() {
		$this->assertSame([], StoragePlaceholders::rows([], StoragePlaceholders::SOURCE_CHANGEABLE, false, $this->l10n));
	}
}
