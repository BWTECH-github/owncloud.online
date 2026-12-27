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

namespace Test\Files\Stream;

use Icewind\Streams\CallbackWrapper;
use OC\Files\Stream\Close;
use Test\TestCase;

class CloseTest extends TestCase {
	/** @var string[] was der Speicher übernommen hat */
	private $stored = [];

	/**
	 * @return resource
	 */
	private function openStream(string $content) {
		$tmpFile = \OC::$server->getTempManager()->getTemporaryFile();
		Close::registerCallback($tmpFile, function ($tmpFile) {
			$this->stored[] = \file_get_contents($tmpFile);
		});
		$stream = \fopen('close://' . $tmpFile, 'w');
		\fwrite($stream, $content);
		return $stream;
	}

	public function testCloseHandsTheContentOver() {
		\fclose($this->openStream('complete'));
		$this->assertSame(['complete'], $this->stored);
	}

	/**
	 * Diese Falle ist der Grund für discard(): PHP schließt vergessene Ströme selbst.
	 */
	public function testForgottenStreamHandsTheContentOver() {
		$stream = $this->openStream('half');
		unset($stream);
		$this->assertSame(['half'], $this->stored);
	}

	public function testDiscard() {
		$stream = $this->openStream('half');
		Close::discard($stream);
		$this->assertSame([], $this->stored);
		$this->assertFalse(\is_resource($stream));

		// und nur dieser eine: der nächste wird wieder übernommen
		$this->assertFalse(Close::isDiscarding());
		\fclose($this->openStream('complete'));
		$this->assertSame(['complete'], $this->stored);
	}

	/**
	 * Verschlüsselung, Kontingent und Virenprüfung legen eigene Hüllen um den Strom.
	 */
	public function testDiscardReachesTheInnerStream() {
		$discarding = null;
		$stream = CallbackWrapper::wrap($this->openStream('half'), null, null, function () use (&$discarding) {
			$discarding = Close::isDiscarding();
		});
		Close::discard($stream);
		$this->assertTrue($discarding);
		$this->assertSame([], $this->stored);
	}

	public function testErrorWhileDiscarding() {
		$stream = CallbackWrapper::wrap($this->openStream('half'), null, null, function () {
			throw new \Exception('follow-up error');
		});
		Close::discard($stream);
		$this->assertSame([], $this->stored);
		$this->assertFalse(Close::isDiscarding());
	}
}
