<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 *
 * Modified by BW-Tech GmbH on 2026-12-06.
 * Changes:
 *   - Ordner: nur noch die Einhängepunkte darunter prüfen statt jeden Unterordner
 *     einzulesen (wie ViewOnlyPlugin::checkViewOnlyCopy)
 *   - assertMayMove: aus einer Freigabe ohne Download nur innerhalb derselben
 *     Freigabe verschieben (wie ViewOnlyPlugin::checkViewOnlyMove)
 */
namespace OCA\OcoMcp\Tools;

use Mcp\Exception\ToolCallException;
use OCP\Files\Folder;
use OCP\Files\Node;

/**
 * Downloadverbot empfangener Freigaben („nur ansehen“) auch über MCP.
 *
 * WebDAV verweigert den Inhalt einer Datei, deren Freigabe das Attribut
 * permissions/download = false trägt (apps/dav/lib/DAV/ViewOnlyPlugin.php),
 * der ZIP-Download ebenso (apps/files_sharing/lib/ViewOnly.php). Die
 * Datei-API selbst prüft nur das Leserecht. Jeder MCP-Weg, der Originaldaten
 * ausgibt, eine unabhängige Kopie anlegt oder etwas aus der Freigabe
 * hinausschiebt, prüft deshalb hier, mit derselben Regel.
 */
final class DownloadGuard {
	private const SHARED_STORAGE = 'OCA\Files_Sharing\SharedStorage';

	/**
	 * Liefert die Speicher der unter einem Pfad eingehängten Einhängepunkte.
	 * Nur für Tests ersetzbar; sonst fragt der Wächter den MountManager des Kerns.
	 *
	 * @internal
	 * @var (callable(string): iterable<object>)|null
	 */
	public static $mountStorages = null;

	/**
	 * @throws ToolCallException wenn der Knoten (bei Ordnern: irgendein Inhalt) nicht heruntergeladen werden darf
	 */
	public static function assertDownloadable(Node $node, string $path): void {
		if (!self::isDownloadable($node)) {
			throw new ToolCallException('Download is not allowed for this item (view-only share): ' . $path);
		}
	}

	/**
	 * Eine Download-Sperre kann nur aus einer eingehängten Freigabe kommen:
	 * geprüft werden der Speicher des Knotens und, bei Ordnern, die Speicher
	 * der Einhängepunkte darunter. Früher las die Prüfung rekursiv jeden
	 * Unterordner ein - bei großen Bäumen zehntausende Abfragen vor der Kopie.
	 */
	public static function isDownloadable(Node $node): bool {
		if (self::viewOnlyShareId($node->getStorage()) !== null) {
			return false;
		}
		if ($node instanceof Folder) {
			foreach (self::storagesBelow($node->getPath()) as $storage) {
				if (self::viewOnlyShareId($storage) !== null) {
					return false;
				}
			}
		}
		return true;
	}

	/**
	 * Verschieben aus dem Inneren einer Freigabe ohne Download nur innerhalb
	 * derselben Freigabe; sonst läge der Inhalt danach frei im eigenen Speicher.
	 * Die Freigabe selbst (ihr Einhängepunkt) verschiebt der Empfänger weiter
	 * wie bisher, dabei wandert nur der Einhängepunkt.
	 *
	 * @throws ToolCallException
	 */
	public static function assertMayMove(Node $node, Folder $targetParent, string $path): void {
		if ($node->getInternalPath() === '') {
			return;
		}
		$own = self::viewOnlyShareId($node->getStorage());
		if ($own !== null && self::viewOnlyShareId($targetParent->getStorage()) !== $own) {
			throw new ToolCallException('Moving this item out of a view-only share is not allowed: ' . $path);
		}
	}

	/**
	 * @return iterable<object>
	 */
	private static function storagesBelow(string $path): iterable {
		if (self::$mountStorages !== null) {
			return (self::$mountStorages)($path);
		}
		$storages = [];
		foreach (\OC\Files\Filesystem::getMountManager()->findIn($path) as $mount) {
			$storage = $mount->getStorage();
			if ($storage !== null) {
				$storages[] = $storage;
			}
		}
		return $storages;
	}

	/**
	 * Kennung der Freigabe, wenn der Speicher eine Freigabe ohne Download ist (sonst null).
	 *
	 * @param object|null $storage
	 */
	private static function viewOnlyShareId($storage): ?string {
		// Als Zeichenkette: files_sharing ist nicht zwingend geladen.
		if ($storage === null || !$storage->instanceOfStorage(self::SHARED_STORAGE)) {
			return null;
		}
		/** @phan-suppress-next-line PhanUndeclaredMethod */
		$share = $storage->getShare();
		$attributes = $share !== null ? $share->getAttributes() : null;
		if ($attributes === null) {
			return null;
		}
		$canDownload = $attributes->getAttribute('permissions', 'download');
		if ($canDownload === null || $canDownload) {
			return null;
		}
		return \method_exists($share, 'getId') ? (string)$share->getId() : \spl_object_hash($share);
	}
}
