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

namespace Test\legacy;

use OC_Defaults;
use OC_Template;
use Test\TestCase;

/**
 * Fenstertitel und Hauptüberschrift der Gastseiten (WCAG 2.4.2, 1.3.1).
 *
 * Eine Vorlage nennt ihren Zweck über die Variable 'pageTitle' - von außen
 * gesetzt oder von der Vorlage selbst; das Layout macht daraus
 * „<Zweck> - <Produkt>“. Bringt der Inhalt eine eigene h1 mit, ist die Marke im
 * Kopf keine Überschrift mehr.
 */
class TemplatePageTitleTest extends TestCase {
	private function title(string $html): string {
		$this->assertSame(1, \preg_match('#<title>\s*(.*?)\s*</title>#s', $html, $matches));
		return $matches[1];
	}

	public function testErrorPageNamesTheErrorInTheTitle(): void {
		$tmpl = new OC_Template('core', '403', 'guest');
		$html = $tmpl->fetchPage();

		$this->assertSame('Access forbidden - ' . (new OC_Defaults())->getTitle(), \html_entity_decode($this->title($html)));
	}

	public function testTitleFromOutsideWinsOverTheErrorHeading(): void {
		$tmpl = new OC_Template('', 'error', 'guest');
		$tmpl->assign('errors', [['error' => 'Something broke.', 'hint' => '']]);
		$tmpl->assign('pageTitle', 'Probe');
		$html = $tmpl->fetchPage();

		$this->assertSame('Probe - ' . (new OC_Defaults())->getTitle(), \html_entity_decode($this->title($html)));
	}

	public function testErrorHeadingLosesItsFullStopInTheTitle(): void {
		$tmpl = new OC_Template('', 'error', 'guest');
		$tmpl->assign('errors', [['error' => 'Something broke.', 'hint' => '']]);
		$html = $tmpl->fetchPage();

		$this->assertSame('Something broke - ' . (new OC_Defaults())->getTitle(), \html_entity_decode($this->title($html)));
	}

	public function testErrorPageHasExactlyOneMainHeading(): void {
		$tmpl = new OC_Template('core', '404', 'guest');
		$html = $tmpl->fetchPage();

		$this->assertSame(1, \preg_match_all('#<h1\b#', $html));
		$this->assertMatchesRegularExpression('#<h1 class="oco-fehlerseite-titel">\s*File not found\s*</h1>#', $html);
	}
}
