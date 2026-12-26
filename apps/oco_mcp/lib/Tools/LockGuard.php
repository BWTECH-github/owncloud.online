<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 */
namespace OCA\OcoMcp\Tools;

use Mcp\Exception\ToolCallException;
use OCP\Files\Folder;
use OCP\Files\Node;
use OCP\Files\Storage\IPersistentLockingStorage;

/**
 * WebDAV-Sperren (LOCK) auch über MCP beachten.
 *
 * Die Sperren prüft sonst nur das Sperr-Plugin des DAV-Servers
 * (Sabre\DAV\Locks\Plugin::validateTokens() mit dem Backend
 * apps/dav/lib/Files/FileLocksBackend.php). Die Datei-API kennt sie nicht:
 * Was ein anderes Programm gesperrt hatte, etwa ein Office-Programm, ließ sich
 * über MCP überschreiben, verschieben und löschen. Jedes schreibende Werkzeug
 * fragt deshalb hier dieselben Sperren ab wie das Backend - am Speicher des
 * Knotens, mit dessen internem Pfad.
 *
 * Auch Sperren des eigenen Kontos zählen. MCP kann kein Sperr-Token
 * mitschicken, und WebDAV weist eine Anfrage ohne Token genauso ab.
 */
final class LockGuard {
	/**
	 * Vorhandener Knoten: Gesperrt ist er selbst oder, mit Tiefe infinity, ein
	 * Ordner darüber. Mit $withChildren zählt wie bei MOVE und DELETE auch
	 * jede Sperre darunter.
	 *
	 * @throws ToolCallException
	 */
	public static function assertUnlocked(Node $node, string $path, bool $withChildren = false): void {
		$storage = self::lockingStorage($node);
		if ($storage !== null && $storage->getLocks($node->getInternalPath(), $withChildren) !== []) {
			throw self::locked($path);
		}
	}

	/**
	 * Neuer Eintrag $name im vorhandenen Ordner $parent: Was es noch nicht
	 * gibt, hat keine eigene Sperre. Es zählen die Sperren mit Tiefe infinity
	 * am Ordner und darüber, abgefragt wie im Backend am Speicher des Ordners.
	 *
	 * @throws ToolCallException
	 */
	public static function assertUnlockedForNew(Folder $parent, string $name, string $path): void {
		$storage = self::lockingStorage($parent);
		if ($storage !== null && $storage->getLocks($parent->getInternalPath() . '/' . $name, false) !== []) {
			throw self::locked($path);
		}
	}

	/**
	 * Der Speicher des Knotens, wenn er WebDAV-Sperren führt.
	 *
	 * @return IPersistentLockingStorage|null
	 */
	private static function lockingStorage(Node $node) {
		$storage = $node->getStorage();
		if ($storage === null || !$storage->instanceOfStorage(IPersistentLockingStorage::class)) {
			return null;
		}
		return $storage;
	}

	private static function locked(string $path): ToolCallException {
		return new ToolCallException('The item is locked (WebDAV lock) and cannot be changed until the lock is released: ' . $path);
	}
}
