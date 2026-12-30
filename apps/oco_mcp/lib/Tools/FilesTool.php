<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 *
 * Modified by BW-Tech GmbH on 2026-12-30.
 * Changes:
 *   - name the reason if the server refuses a change, never leave an empty file behind
 *   - new names must pass the checks of WebDAV, reserved extensions are refused
 *   - the write tools leave alone what is locked over WebDAV (LockGuard)
 *   - files_write and files_mkdir check the create permission on the target folder
 *   - route every MCP path through one strict gate and stop leaking backend errors
 *   - 1.0.1 — read-only tool gating + request/path hardening
 *   - file resources, image viewing, and optional AI document search
 *   - add oco_mcp — Model Context Protocol server for AI assistants
 */
namespace OCA\OcoMcp\Tools;

use Mcp\Exception\ToolCallException;
use Mcp\Schema\Content\ImageContent;
use OC\Files\Filesystem;
use OC\Files\View;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\Files\Folder;
use OCP\Files\ForbiddenException;
use OCP\Files\InvalidPathException;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\Lock\LockedException;

/**
 * File tools: browse, read, search and (when enabled) modify the acting user's files.
 */
class FilesTool {
	use WriteGuard;
	private const MAX_WRITE_BYTES = 1048576;
	private const MAX_LIST_ENTRIES = 1000;

	private IRootFolder $rootFolder;
	private string $userId;

	public function __construct(IRootFolder $rootFolder, string $userId, bool $writeEnabled) {
		$this->rootFolder = $rootFolder;
		$this->userId = $userId;
		$this->writeEnabled = $writeEnabled;
	}

	/**
	 * List the files and folders directly inside a directory.
	 *
	 * @param string $path Directory path relative to the user's root, e.g. "/" or "/Documents".
	 * @param int $limit Maximum entries per page (default 200, max 1000).
	 * @param int $offset Zero-based page offset.
	 * @return array The directory entries with name, path, type, size, mtime and mimetype.
	 */
	public function list(string $path = '/', int $limit = 200, int $offset = 0): array {
		$node = $this->getNode($path);
		if (!$node instanceof Folder) {
			throw new ToolCallException('Not a directory: ' . $path);
		}
		$limit = \max(1, \min($limit, self::MAX_LIST_ENTRIES));
		$offset = \max(0, $offset);
		$entries = [];
		$listing = $node->getDirectoryListing();
		foreach (\array_slice($listing, $offset, $limit) as $child) {
			$entries[] = $this->describe($child);
		}
		return [
			'path' => $this->relPath($node),
			'count' => \count($entries),
			'total' => \count($listing),
			'offset' => $offset,
			'limit' => $limit,
			'has_more' => $offset + \count($entries) < \count($listing),
			'entries' => $entries,
		];
	}

	/**
	 * Get metadata about a single file or folder.
	 *
	 * @param string $path Path relative to the user's root.
	 * @return array The node metadata.
	 */
	public function info(string $path): array {
		return $this->describe($this->getNode($path));
	}

	/**
	 * Read the contents of a text file. Binary files are returned base64-encoded.
	 *
	 * @param string $path Path to the file relative to the user's root.
	 * @param int $max_bytes Maximum number of bytes to return (default 1 MiB).
	 * @return array The file contents plus an "encoding" of "utf-8" or "base64" and a "truncated" flag.
	 */
	public function read(string $path, int $max_bytes = 1048576): array {
		$node = $this->getNode($path);
		if (!$node instanceof File) {
			throw new ToolCallException('Not a file: ' . $path);
		}
		DownloadGuard::assertDownloadable($node, $this->relPath($node));
		$max_bytes = \max(1, \min($max_bytes, 10 * 1048576));
		// Stream at most $max_bytes so a multi-GB file never gets pulled into
		// memory whole (getContent() would). Truncation is decided from the size.
		$size = $node->getSize();
		$handle = $node->fopen('r');
		if ($handle === false) {
			throw new ToolCallException('Cannot open file for reading: ' . $path);
		}
		try {
			$data = \stream_get_contents($handle, $max_bytes);
		} finally {
			\fclose($handle);
		}
		if ($data === false) {
			$data = '';
		}
		$truncated = $size > $max_bytes;
		$isUtf8 = $data === '' || \mb_check_encoding($data, 'UTF-8');
		return [
			'path' => $this->relPath($node),
			'encoding' => $isUtf8 ? 'utf-8' : 'base64',
			'content' => $isUtf8 ? $data : \base64_encode($data),
			'truncated' => $truncated,
			'size' => $node->getSize(),
		];
	}

	/**
	 * View an image file so the model can actually see it. Returns the image as
	 * visual content (not text). Only image files up to 5 MB are supported.
	 *
	 * @param string $path Path to an image file relative to the user's root.
	 */
	public function viewImage(string $path): ImageContent {
		$node = $this->getNode($path);
		if (!$node instanceof File) {
			throw new ToolCallException('Not a file: ' . $path);
		}
		$mime = $node->getMimetype();
		if (!\str_starts_with($mime, 'image/')) {
			throw new ToolCallException('Not an image file (' . $mime . '): ' . $path);
		}
		if ($node->getSize() > 5 * 1048576) {
			throw new ToolCallException('Image too large to view (max 5 MB): ' . $path);
		}
		DownloadGuard::assertDownloadable($node, $this->relPath($node));
		return new ImageContent(\base64_encode($node->getContent()), $mime);
	}

	/**
	 * Search the user's files by name (substring match).
	 *
	 * @param string $query The search term to match against file and folder names.
	 * @param int $limit Maximum number of results (default 50).
	 * @return array Matching nodes.
	 */
	public function search(string $query, int $limit = 50): array {
		// Ein einzelnes Zeichen trifft fast jeden Namen; Folder::search baut alle
		// Treffer als Knoten, bevor hier gekürzt wird.
		if (\mb_strlen(\trim($query)) < 2) {
			throw new ToolCallException('The search term must have at least 2 characters.');
		}
		$limit = \max(1, \min($limit, 200));
		$results = [];
		foreach ($this->userFolder()->search($query) as $node) {
			$results[] = $this->describe($node);
			if (\count($results) >= $limit) {
				break;
			}
		}
		return ['query' => $query, 'count' => \count($results), 'results' => $results];
	}

	/**
	 * Create or overwrite a text file. Requires write access.
	 *
	 * @param string $path Destination path relative to the user's root.
	 * @param string $content The file contents to write (max 1 MiB decoded).
	 * @param bool $base64 Set true if "content" is base64-encoded binary data.
	 * @return array Metadata of the written file.
	 */
	public function write(string $path, string $content, bool $base64 = false): array {
		$this->assertWrite();
		$path = $this->clean($path);
		if ($path === '/') {
			throw new ToolCallException('Cannot write to the user root.');
		}
		$data = $base64 ? \base64_decode($content, true) : $content;
		if ($data === false) {
			throw new ToolCallException('Invalid base64 content.');
		}
		if (\strlen($data) > self::MAX_WRITE_BYTES) {
			throw new ToolCallException('File content is too large (max 1 MiB).');
		}
		$this->assertNotReserved($path);
		$folder = $this->userFolder();
		try {
			$node = $folder->get($path);
		} catch (NotFoundException) {
			$this->createFile($folder, $path, $data);
			return $this->describe($folder->get($path));
		}
		if (!$node instanceof File) {
			throw new ToolCallException('Path is a directory: ' . $path);
		}
		LockGuard::assertUnlocked($node, $path);
		if (!$node->isUpdateable()) {
			throw new ToolCallException('Writing a file is not permitted here: ' . $path);
		}
		$this->assertSpace($node->getPath(), \strlen($data) - (int)$node->getSize(), $path);
		$this->change('The file could not be written: ' . $path, static fn () => $node->putContent($data));
		return $this->describe($node);
	}

	/**
	 * Datei und Inhalt entstehen in einem Schritt. newFile() legte die Datei erst
	 * leer an, und leer blieb sie liegen, wenn danach das Kontingent oder der
	 * Virenscanner den Inhalt ablehnte.
	 */
	private function createFile(Folder $folder, string $path, string $data): void {
		$parent = $this->targetParent($folder, $path);
		$this->assertNameAllowed($parent, \basename($path));
		$this->assertCreatable($parent, $path);
		// Inhalt schreiben verlangt auch an einer neuen Datei das Änderungsrecht.
		if (!$parent->isUpdateable()) {
			throw new ToolCallException('Writing a file is not permitted here: ' . $path);
		}
		LockGuard::assertUnlockedForNew($parent, \basename($path), $path);
		$target = $folder->getFullPath($path);
		$this->assertSpace($target, \strlen($data), $path);
		$this->change('The file could not be written: ' . $path, static function () use ($target, $data): void {
			if (!\is_int((new View())->file_put_contents($target, $data))) {
				throw new NotPermittedException();
			}
		});
	}

	/**
	 * Create a directory (and missing parents). Requires write access.
	 *
	 * @param string $path Directory path to create, relative to the user's root.
	 * @return array Metadata of the created folder.
	 */
	public function mkdir(string $path): array {
		$this->assertWrite();
		$path = $this->clean($path);
		if ($path === '/') {
			throw new ToolCallException('Cannot create the user root.');
		}
		$this->assertNotReserved($path);
		$folder = $this->userFolder();
		// Vom Wurzelordner aus Ebene für Ebene: Vorhandene Ordner werden
		// durchlaufen, fehlende einzeln in ihrem Elternordner angelegt.
		$current = $folder;
		$currentPath = '';
		$missing = \array_values(\array_filter(\explode('/', $path), 'strlen'));
		while ($missing !== [] && $folder->nodeExists($currentPath . '/' . $missing[0])) {
			$currentPath .= '/' . \array_shift($missing);
			$node = $this->getNode($currentPath);
			if (!$node instanceof Folder) {
				throw new ToolCallException('Path is a file: ' . $currentPath);
			}
			$current = $node;
		}
		// Erst alle Namen prüfen, dann anlegen: Bei einem verbotenen Namen weiter
		// hinten blieben sonst die Ordner davor liegen.
		foreach ($missing as $name) {
			$this->assertNameAllowed($current, $name);
		}
		foreach ($missing as $name) {
			$this->assertCreatable($current, $path);
			LockGuard::assertUnlockedForNew($current, $name, $path);
			$current = $this->change('The folder could not be created: ' . $path, static fn () => $current->newFolder($name));
		}
		return $this->describe($current);
	}

	/**
	 * Move or rename a file or folder. Requires write access.
	 *
	 * @param string $source Existing path relative to the user's root.
	 * @param string $target Destination path relative to the user's root.
	 * @return array Metadata of the moved node.
	 */
	public function move(string $source, string $target): array {
		$this->assertWrite();
		$folder = $this->userFolder();
		$source = $this->clean($source);
		$target = $this->clean($target);
		$this->assertMutablePath($source, $target);
		$this->assertNotReserved($target);
		$node = $this->getNode($source);
		$this->assertTargetFree($folder, $target);
		$parent = $this->targetParent($folder, $target);
		$this->assertNameAllowed($parent, \basename($target));
		// Wie WebDAV (ObjectTree::move): Umbenennen im selben Ordner braucht das
		// Änderungsrecht, Verschieben in einen anderen Ordner das Löschrecht an
		// der Quelle. Einhängepunkte (empfangene Freigaben) wandern frei.
		if ($node->getInternalPath() !== '') {
			$sameFolder = $node->getParent()->getId() === $parent->getId();
			if ($sameFolder ? !$node->isUpdateable() : !$node->isDeletable()) {
				throw new ToolCallException('Moving is not permitted for this item: ' . $source);
			}
			if ($node->getStorage() !== $parent->getStorage()) {
				$this->assertSpace($folder->getFullPath($target), (int)$node->getSize(), $target);
			}
		}
		$this->assertCreatable($parent, $target);
		DownloadGuard::assertMayMove($node, $parent, $source);
		// Wie MOVE über WebDAV: An der Quelle zählen auch Sperren darunter.
		LockGuard::assertUnlocked($node, $source, true);
		LockGuard::assertUnlockedForNew($parent, \basename($target), $target);
		$this->change('The item could not be moved: ' . $source, static fn () => $node->move($folder->getFullPath($target)));
		return $this->describe($folder->get($target));
	}

	/**
	 * Copy a file or folder. Requires write access.
	 *
	 * @param string $source Existing path relative to the user's root.
	 * @param string $target Destination path relative to the user's root.
	 * @return array Metadata of the copied node.
	 */
	public function copy(string $source, string $target): array {
		$this->assertWrite();
		$folder = $this->userFolder();
		$source = $this->clean($source);
		$target = $this->clean($target);
		$this->assertMutablePath($source, $target);
		$this->assertNotReserved($target);
		$node = $this->getNode($source);
		$this->assertTargetFree($folder, $target);
		$parent = $this->targetParent($folder, $target);
		$this->assertNameAllowed($parent, \basename($target));
		$this->assertCreatable($parent, $target);
		// Eine Kopie ist ein Download in den eigenen Speicher.
		DownloadGuard::assertDownloadable($node, $source);
		// Wie COPY über WebDAV: Nur das Ziel zählt, aus einer gesperrten Datei
		// heraus darf kopiert werden.
		LockGuard::assertUnlockedForNew($parent, \basename($target), $target);
		$this->assertSpace($folder->getFullPath($target), (int)$node->getSize(), $target);
		$this->change('The item could not be copied: ' . $source, static fn () => $node->copy($folder->getFullPath($target)));
		return $this->describe($folder->get($target));
	}

	/**
	 * Delete a file or folder (moves it to the trash bin). Requires write access.
	 *
	 * @param string $path Path relative to the user's root.
	 * @return array A confirmation with the deleted path.
	 */
	public function delete(string $path): array {
		$this->assertWrite();
		$path = $this->clean($path);
		if ($path === '/') {
			throw new ToolCallException('Deleting the user root is forbidden.');
		}
		$node = $this->getNode($path);
		// Wie DELETE über WebDAV: Auch Sperren unterhalb zählen.
		LockGuard::assertUnlocked($node, $path, true);
		if (!$node->isDeletable()) {
			throw new ToolCallException('Deleting is not permitted for this item: ' . $path);
		}
		$rel = $this->relPath($node);
		$this->change('The item could not be deleted: ' . $path, static fn () => $node->delete());
		return ['deleted' => $rel];
	}

	private function userFolder(): Folder {
		return $this->rootFolder->getUserFolder($this->userId);
	}

	private function getNode(string $path): Node {
		return PathHelper::node($this->userFolder(), $path);
	}

	private function clean(string $path): string {
		return PathHelper::clean($path);
	}

	private function assertMutablePath(string $source, string $target): void {
		if ($source === '/' || $target === '/') {
			throw new ToolCallException('Moving or copying the user root is forbidden.');
		}
	}

	/**
	 * Ein vorhandenes Ziel bleibt unangetastet. Der Kern hätte es beim
	 * Verschieben/Kopieren direkt im Speicher gelöscht - ohne Papierkorb, ohne
	 * Version und ohne Löschrecht (Local::rename, Common::copy).
	 */
	private function assertTargetFree(Folder $folder, string $target): void {
		if ($folder->nodeExists($target)) {
			throw new ToolCallException('The target already exists: ' . $target
				. '. Choose another name or delete it first (files_delete moves it to the trash bin).');
		}
	}

	private function targetParent(Folder $folder, string $target): Folder {
		$dir = \dirname($target);
		$parent = ($dir === '/' || $dir === '.' || $dir === '\\') ? $folder : $this->getNode($dir);
		if (!$parent instanceof Folder) {
			throw new ToolCallException('The target folder does not exist: ' . $dir);
		}
		return $parent;
	}

	/**
	 * Endungen unfertiger Uploads, im ganzen Zielpfad und vor jedem Zugriff: Einen
	 * Pfad mit ".part" meldet der Kern immer als vorhandene Datei mit allen Rechten
	 * (View::getPartFileInfo). files_write schrieb damit an Datei-Cache und Kontingent
	 * vorbei, sogar in eine nur lesbar empfangene Freigabe.
	 */
	private function assertNotReserved(string $path): void {
		foreach (\explode('/', $path) as $name) {
			if (\preg_match('/' . FileInfo::BLACKLIST_FILES_REGEX . '/', $name) === 1) {
				throw new ToolCallException('This extension is reserved for unfinished uploads and not allowed: ' . $name);
			}
		}
	}

	/**
	 * Ein neuer Name muss die beiden Prüfungen bestehen, die WebDAV vor dem Anlegen
	 * macht (Sabre\Directory, ObjectTree::copy). newFile(), newFolder() und copy()
	 * prüfen ihn nicht. Die Meldung nennt nur den Namen: Der Text der Ausnahme
	 * kommt aus dem Kern oder vom Speicher.
	 */
	private function assertNameAllowed(Folder $parent, string $name): void {
		try {
			(new View())->verifyPath($parent->getPath(), $name);
			$allowed = !Filesystem::isForbiddenFileOrDir($name);
		} catch (InvalidPathException) {
			$allowed = false;
		}
		if (!$allowed) {
			throw new ToolCallException('This name is not allowed (blocked, too long or with invalid characters): ' . $name);
		}
	}

	/**
	 * Der Kern prüft das Erstellen-Recht nur an dem Ordner, auf dem newFile()
	 * oder newFolder() aufgerufen wird, nicht am Ziel des übergebenen Pfads
	 * (Node\Folder), und SharedStorage prüft bei touch und mkdir gar nicht.
	 * Deshalb wird hier der Ordner geprüft, in dem tatsächlich etwas entsteht.
	 */
	private function assertCreatable(Folder $parent, string $path): void {
		if (!$parent->isCreatable()) {
			throw new ToolCallException('Creating is not permitted here: ' . $path);
		}
	}

	/**
	 * Fehlenden Platz vorher nennen: Der Kern meldet ihn wie ein fehlendes Recht.
	 * Ein negativer Wert heißt dort "unbekannt" oder "unbegrenzt".
	 */
	private function assertSpace(string $fullPath, int $bytes, string $path): void {
		$free = (new View())->free_space($fullPath);
		if (\is_numeric($free) && $free >= 0 && $bytes > $free) {
			throw new ToolCallException('Not enough storage space for: ' . $path);
		}
	}

	/**
	 * Führt eine Änderung aus und nennt den Grund, wenn der Server sie ablehnt.
	 * Ungefangen käme beim Nutzer nur "Error while executing tool" an.
	 *
	 * Eine NotPermittedException steht im Kern für fehlendes Recht, fehlenden Platz
	 * und jedes andere Scheitern, ohne Text oder mit vollem Pfad: Dafür gibt es den
	 * festen Text. Der Text einer ForbiddenException ist für Nutzer geschrieben
	 * (Virenfund, Regel der Firewall) und geht unverändert hinaus, wie bei WebDAV.
	 */
	private function change(string $refusal, callable $action): mixed {
		try {
			return $action();
		} catch (ForbiddenException $e) {
			throw new ToolCallException($e->getMessage() !== '' ? $e->getMessage() : $refusal);
		} catch (NotPermittedException) {
			throw new ToolCallException($refusal);
		} catch (LockedException) {
			throw new ToolCallException($refusal . ' (in use right now, try again in a moment)');
		}
	}

	private function relPath(Node $node): string {
		$root = $this->userFolder()->getPath();
		$full = $node->getPath();
		$rel = \substr($full, \strlen($root));
		return $rel === '' || $rel === false ? '/' : $rel;
	}

	private function describe(Node $node): array {
		$isFolder = $node->getType() === \OCP\Files\FileInfo::TYPE_FOLDER;
		return [
			'name' => $node->getName(),
			'path' => $this->relPath($node),
			'type' => $isFolder ? 'folder' : 'file',
			'size' => $node->getSize(),
			'mtime' => $node->getMTime(),
			'mimetype' => $isFolder ? 'httpd/unix-directory' : $node->getMimetype(),
			'id' => $node->getId(),
			'permissions' => $node->getPermissions(),
		];
	}
}
