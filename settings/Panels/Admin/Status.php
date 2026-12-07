<?php
/**
 * @author Martin Mattel <martin.mattel@diemattels.at>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-02.
 * Changes:
 *   - Show hostname in public status panel
 *   - Prepare ownCloud.online 11.0.2 release
 *   - Readable status values without the entries of the version card
 */

namespace OC\Settings\Panels\Admin;

use OCP\Settings\ISettings;
use OCP\Template;

class Status implements ISettings {
	public function getPriority() {
		return 0;
	}

	public function getPanel() {
		$tmpl = new Template('settings', 'panels/admin/status');
		$values = \OCP\Util::getStatusInfo();
		// Nur, was die Karte "Version" desselben Bereichs nicht schon zeigt:
		// Version, Ausgabe und Produktname stehen dort; "installed" ist auf
		// dieser Seite immer wahr.
		$tmpl->assign('maintenance', (bool)$values['maintenance']);
		$tmpl->assign('needsDbUpgrade', (bool)$values['needsDbUpgrade']);
		$tmpl->assign('hostname', (string)($values['hostname'] ?? ''));
		return $tmpl;
	}

	public function getSectionID() {
		return 'general';
	}
}
