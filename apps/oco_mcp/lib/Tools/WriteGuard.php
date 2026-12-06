<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 *
 * Modified by BW-Tech GmbH on 2026-07-06.
 * Changes:
 *   - add oco_mcp — Model Context Protocol server for AI assistants
 */
namespace OCA\OcoMcp\Tools;

use Mcp\Exception\ToolCallException;

/**
 * Shared write / admin gating for tool classes. The flags are set from the
 * request context: $writeEnabled requires BOTH the app config "enable_write"
 * and the acting user being a member of a group named in "write_groups"
 * (see McpController::writeAccessForRequest()); $isAdmin is passed separately.
 */
trait WriteGuard {
	private bool $writeEnabled = false;

	private function assertWrite(): void {
		if (!$this->writeEnabled) {
			// Seit dem C3-Fix genügt "enable_write" allein nicht mehr: zusätzlich
			// muss das Konto in einer der Gruppen aus "write_groups" stehen (leere
			// Liste = niemand). Die Meldung muss beide Bedingungen nennen, sonst
			// setzt ein Administrator nur die erste und sucht danach den Fehler.
			throw new ToolCallException(
				'Write access is disabled on this MCP connection. It requires BOTH the '
				. '"enable_write" setting AND membership in one of the groups listed in '
				. '"write_groups" (an empty list grants write access to nobody). '
				. 'An administrator can enable it with: '
				. 'occ config:app:set oco_mcp enable_write --value=yes '
				. 'and occ config:app:set oco_mcp write_groups --value=<group>'
			);
		}
	}

	private function assertAdmin(bool $isAdmin): void {
		if (!$isAdmin) {
			throw new ToolCallException('This tool requires owncloud.online administrator privileges.');
		}
	}
}
