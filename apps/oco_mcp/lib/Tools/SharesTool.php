<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 *
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - shares_create_user stores the user id of the account, not the input
 *   - route every MCP path through one strict gate and stop leaking backend errors
 *   - add oco_mcp — Model Context Protocol server for AI assistants
 */
namespace OCA\OcoMcp\Tools;

use Mcp\Exception\ToolCallException;
use OCP\Constants;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\IConfig;
use OCP\IGroupManager;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserManager;
use OCP\Share;
use OCP\Share\IManager as IShareManager;
use OCP\Share\IShare;

/**
 * Share tools: list the acting user's shares and (when enabled) create public
 * links, share with other users, and remove shares.
 */
class SharesTool {
	use WriteGuard;

	private IShareManager $shareManager;
	private IRootFolder $rootFolder;
	private IURLGenerator $urlGenerator;
	private IUserManager $userManager;
	private string $userId;
	private ?IConfig $config;
	private ?IGroupManager $groupManager;
	private ?IUser $user;

	/**
	 * Zulässige Rechte eines öffentlichen Links, wie die Rollen der
	 * Oberfläche und der OCS-API (Share20OcsController::createShare): nur
	 * ansehen, nur hochladen, ansehen+hochladen, bearbeiten (Datei),
	 * ansehen+hochladen+bearbeiten+löschen. Nur für diese Rollen kennt der
	 * Share-Manager die Kennwortpflicht (Manager::passwordMustBeEnforced).
	 */
	private const LINK_ROLES = [
		Constants::PERMISSION_READ,
		Constants::PERMISSION_CREATE,
		Constants::PERMISSION_READ | Constants::PERMISSION_UPDATE,
		Constants::PERMISSION_READ | Constants::PERMISSION_CREATE,
		Constants::PERMISSION_READ | Constants::PERMISSION_CREATE | Constants::PERMISSION_UPDATE | Constants::PERMISSION_DELETE,
	];

	private const TYPES = [
		Share::SHARE_TYPE_USER,
		Share::SHARE_TYPE_GROUP,
		Share::SHARE_TYPE_LINK,
	];

	public function __construct(
		IShareManager $shareManager,
		IRootFolder $rootFolder,
		IURLGenerator $urlGenerator,
		IUserManager $userManager,
		string $userId,
		bool $writeEnabled,
		?IConfig $config = null,
		?IGroupManager $groupManager = null,
		?IUser $user = null
	) {
		$this->shareManager = $shareManager;
		$this->rootFolder = $rootFolder;
		$this->urlGenerator = $urlGenerator;
		$this->userManager = $userManager;
		$this->userId = $userId;
		$this->writeEnabled = $writeEnabled;
		$this->config = $config;
		$this->groupManager = $groupManager;
		$this->user = $user;
	}

	/**
	 * List shares created by the acting user.
	 *
	 * @param string $path Optional path relative to the user's root to filter by (empty = all).
	 * @param int $limit Maximum number of shares to return (default 100).
	 * @return array The shares, each with id, type, target, permissions and (for links) a URL.
	 */
	public function list(string $path = '', int $limit = 100): array {
		$node = null;
		if ($path !== '') {
			$node = $this->node($path);
		}
		$limit = \max(1, \min($limit, 500));
		$shares = [];
		foreach (self::TYPES as $type) {
			$remaining = $limit - \count($shares);
			if ($remaining <= 0) {
				break;
			}
			foreach ($this->shareManager->getSharesBy($this->userId, $type, $node, false, $remaining, 0) as $share) {
				if (\count($shares) >= $limit) {
					break;
				}
				$shares[] = $this->describe($share);
			}
		}
		return ['count' => \count($shares), 'shares' => $shares];
	}

	/**
	 * Create a public link share for a file or folder. Requires write access.
	 *
	 * @param string $path Path relative to the user's root to share.
	 * @param string $password Optional password to protect the link (empty = none).
	 * @param int $permissions Permission bitmask: 1=view, 4=upload only (folders), 5=view+upload (folders), 15=view+upload+edit+delete (folders), 3=edit (files). Default 1.
	 * @return array The created share including its public URL.
	 */
	public function createLink(string $path, string $password = '', int $permissions = Constants::PERMISSION_READ): array {
		$this->assertWrite();
		$node = $this->node($path);
		$this->assertMayCreatePublicLink();
		// Weiterteilen gibt es bei Links nicht; sonst nur die Rollen der
		// Oberfläche, damit die Kennwortpflicht des Admins greift.
		$permissions &= ~Constants::PERMISSION_SHARE;
		if (!\in_array($permissions, self::LINK_ROLES, true)) {
			throw new ToolCallException('Unsupported link permissions. Use 1 (view), 4 (upload only), 5 (view and upload), 15 (view, upload, edit and delete) or 3 (edit, files only).');
		}
		if (($permissions & Constants::PERMISSION_CREATE) && !$node instanceof Folder) {
			throw new ToolCallException('Upload permissions are only possible for folders.');
		}
		$share = $this->shareManager->newShare();
		$share->setNode($node)
			->setShareType(Share::SHARE_TYPE_LINK)
			->setSharedBy($this->userId)
			->setPermissions($permissions);
		if ($password !== '') {
			$share->setPassword($password);
		}
		return $this->describe($this->shareManager->createShare($share));
	}

	/**
	 * Share a file or folder with another owncloud.online user. Requires write access.
	 *
	 * @param string $path Path relative to the user's root to share.
	 * @param string $share_with The user id of the recipient.
	 * @param int $permissions Permission bitmask (1=read, 15=read+write, 31=all). Default 31.
	 * @return array The created share.
	 */
	public function createUser(string $path, string $share_with, int $permissions = Constants::PERMISSION_ALL): array {
		$this->assertWrite();
		$node = $this->node($path);
		// Der Kern findet „BOB“ als Konto „bob“, vergleicht Empfänger aber genau. Ab
		// hier zählt deshalb nur die Kennung des Kontos, wie bei der OCS-API.
		$recipient = $this->userManager->get($share_with);
		if ($recipient === null) {
			throw new ToolCallException('User not found: ' . $share_with);
		}
		$share = $this->shareManager->newShare();
		$share->setNode($node)
			->setShareType(Share::SHARE_TYPE_USER)
			->setSharedBy($this->userId)
			->setSharedWith($recipient->getUID())
			->setPermissions($permissions);
		// Wie die OCS-API: Ist die automatische Annahme global oder beim
		// Empfänger aus, bleibt die Freigabe ausstehend, bis er sie annimmt.
		$share->setState($this->recipientAutoAccepts($recipient->getUID()) ? Share::STATE_ACCEPTED : Share::STATE_PENDING);
		return $this->describe($this->shareManager->createShare($share));
	}

	/**
	 * Gruppenliste für öffentliche Links (Einstellung „Öffentliche Links nur
	 * für bestimmte Gruppen“), wie Share20OcsController::createShare.
	 *
	 * @throws ToolCallException
	 */
	private function assertMayCreatePublicLink(): void {
		if ($this->config === null || $this->groupManager === null || $this->user === null
			|| !\class_exists(\OCA\Files_Sharing\SharingAllowlist::class)) {
			return;
		}
		$allowlist = new \OCA\Files_Sharing\SharingAllowlist($this->config, $this->groupManager);
		if ($allowlist->isPublicShareSharersGroupsAllowlistEnabled()
			&& !$allowlist->isUserInPublicShareSharersGroupsAllowlist($this->user)) {
			throw new ToolCallException('Public link creation is only possible for certain groups.');
		}
	}

	private function recipientAutoAccepts(string $recipient): bool {
		if ($this->config === null) {
			return true;
		}
		if ($this->config->getAppValue('core', 'shareapi_auto_accept_share', 'yes') !== 'yes') {
			return false;
		}
		return $this->config->getUserValue($recipient, 'files_sharing', 'auto_accept_share', 'yes') === 'yes';
	}

	/**
	 * Delete a share by its id. Requires write access.
	 *
	 * @param string $share_id The share id (as returned by shares_list).
	 * @return array A confirmation.
	 */
	public function delete(string $share_id): array {
		$this->assertWrite();
		$share = $this->shareManager->getShareById($share_id);
		if ($share->getSharedBy() !== $this->userId) {
			throw new ToolCallException('You can only delete shares you created.');
		}
		$this->shareManager->deleteShare($share);
		return ['deleted' => $share_id];
	}

	/**
	 * Resolve a client path through the shared strict gate (see PathHelper).
	 */
	private function node(string $path): Node {
		return PathHelper::node($this->rootFolder->getUserFolder($this->userId), $path);
	}

	private function describe(IShare $share): array {
		$out = [
			'id' => $share->getFullId(),
			'type' => $this->typeName($share->getShareType()),
			'path' => $share->getTarget(),
			'permissions' => $share->getPermissions(),
			'shared_with' => $share->getSharedWith(),
			'owner' => $share->getShareOwner(),
		];
		$token = $share->getToken();
		if ($token) {
			$out['url'] = $this->urlGenerator->linkToRouteAbsolute(
				'files_sharing.sharecontroller.showShare',
				['token' => $token]
			);
			$out['token'] = $token;
		}
		return $out;
	}

	private function typeName(int $type): string {
		switch ($type) {
			case Share::SHARE_TYPE_USER: return 'user';
			case Share::SHARE_TYPE_GROUP: return 'group';
			case Share::SHARE_TYPE_LINK: return 'link';
			default: return 'type-' . $type;
		}
	}
}
