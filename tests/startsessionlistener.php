<?php
/**
 * Copyright (c) 2014 Thomas Müller <deepdiver@owncloud.com>
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 */

/**
 * Starts a new session before each test execution
 */
class StartSessionListener implements PHPUnit\Framework\TestListener {
	public function addError(PHPUnit\Framework\Test $test, \Throwable $t, float $time): void {
	}

	public function addWarning(\PHPUnit\Framework\Test $test, \PHPUnit\Framework\Warning $e, float $time): void {
	}

	public function addFailure(PHPUnit\Framework\Test $test, PHPUnit\Framework\AssertionFailedError $e, float $time): void {
	}

	public function addIncompleteTest(PHPUnit\Framework\Test $test, \Throwable $t, float $time): void {
	}

	public function addRiskyTest(PHPUnit\Framework\Test $test, \Throwable $t, float $time): void {
	}

	public function addSkippedTest(PHPUnit\Framework\Test $test, \Throwable $t, float $time): void {
	}

	public function startTestSuite(PHPUnit\Framework\TestSuite $suite): void {
	}

	public function endTestSuite(PHPUnit\Framework\TestSuite $suite): void {
	}

	public function startTest(PHPUnit\Framework\Test $test): void {
	}

	public function endTest(PHPUnit\Framework\Test $test, float $time): void {
		// Die Sitzung im Speicher für den nächsten Test wieder öffnen. Direkt,
		// denn Memory::reopen() lässt eine geschlossene Sitzung geschlossen.
		$session = \OC::$server->getSession();
		if ($session instanceof \OC\Session\Memory) {
			(function () {
				$this->sessionClosed = false;
			})->call($session);
		}
	}
}
