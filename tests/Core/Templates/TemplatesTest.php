<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-24.
 * Changes:
 *   - update stale expectations for PHP 8.4 and fork rebrand
 */

namespace Tests\Core\Templates;

use Test\TestCase;

class TemplatesTest extends TestCase {
	/**
	 * Die Fehlerseiten binden error.part ein. Das kann nur OC_Template
	 * (inc()), nicht die Grundklasse, mit der assertTemplate() arbeitet.
	 */
	private function renderErrorPage(string $name): string {
		$template = new \OC_Template('core', $name, '');
		return $template->fetchPage();
	}

	public function test403() {
		$html = $this->renderErrorPage('403');
		$this->assertStringContainsString('<h1 class="oco-fehlerseite-titel">Access forbidden</h1>', $html);
		$this->assertStringContainsString('<p class="oco-fehlerseite-text">Your account does not have permission for this page.</p>', $html);
	}

	public function test404() {
		$html = $this->renderErrorPage('404');
		$this->assertStringContainsString('<h1 class="oco-fehlerseite-titel">File not found</h1>', $html);
		$this->assertStringContainsString('<p class="oco-fehlerseite-text">The specified document has not been found on the server.</p>', $html);
	}
}
