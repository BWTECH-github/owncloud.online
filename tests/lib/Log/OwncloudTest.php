<?php
/**
 *
 * This library is free software; you can redistribute it and/or
 * modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
 * License as published by the Free Software Foundation; either
 * version 3 of the License, or any later version.
 *
 * This library is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU AFFERO GENERAL PUBLIC LICENSE for more details.
 *
 * You should have received a copy of the GNU Affero General Public
 * License along with this library.  If not, see <http://www.gnu.org/licenses/>.
 */

namespace Test\Log;

use OC\Log\Owncloud;
use Test\TestCase;

/**
 * Class OwncloudTest
 *
 * @group DB
 */
class OwncloudTest extends TestCase {
	private $restore_logfile;
	private $restore_logdateformat;

	protected function setUp(): void {
		parent::setUp();
		$config = \OC::$server->getConfig();
		$this->restore_logfile = $config->getSystemValue("logfile");
		$this->restore_logdateformat = $config->getSystemValue('logdateformat');
		
		$config->setSystemValue("logfile", $config->getSystemValue('datadirectory') . "/logtest");
		Owncloud::init();
	}
	protected function tearDown(): void {
		$config = \OC::$server->getConfig();
		if (isset($this->restore_logfile)) {
			$config->getSystemValue("logfile", $this->restore_logfile);
		} else {
			$config->deleteSystemValue("logfile");
		}
		if (isset($this->restore_logdateformat)) {
			$config->getSystemValue("logdateformat", $this->restore_logdateformat);
		} else {
			$config->deleteSystemValue("restore_logdateformat");
		}
		Owncloud::init();
		parent::tearDown();
	}

	public function testSanitizeUrlMasksTokens(): void {
		$masked = Owncloud::sanitizeUrl('/index.php/apps/oco_office/wopi/files/7?access_token=4f1a9c&access_token_ttl=0');
		$this->assertStringStartsWith('/index.php/apps/oco_office/wopi/files/7?access_token=', $masked);
		$this->assertStringNotContainsString('4f1a9c', $masked);
		$masked = Owncloud::sanitizeUrl('/x?a=1&requesttoken=abcTOKEN&password=geheim');
		$this->assertStringNotContainsString('abcTOKEN', $masked);
		$this->assertStringNotContainsString('geheim', $masked);
		$this->assertSame('/remote.php/dav/files/u/a.txt', Owncloud::sanitizeUrl('/remote.php/dav/files/u/a.txt'));
	}

	/**
	 * Signatur signierter Adressen und Rücksetz-Token im Pfad dürfen nicht im
	 * Protokoll landen - mit beiden ließe sich handeln, solange sie gelten.
	 */
	public function testSanitizeUrlMasksSignatureAndResetToken(): void {
		$this->assertSame(
			'/remote.php/dav/files/u/a.txt?OC-Credential=xxx&OC-Date=2026-11-09T10:00:00.000Z&OC-Expires=1200&OC-Verb=GET&OC-Signature=xxx',
			Owncloud::sanitizeUrl('/remote.php/dav/files/u/a.txt?OC-Credential=u&OC-Date=2026-11-09T10:00:00.000Z&OC-Expires=1200&OC-Verb=GET&OC-Signature=9f2b6c1e')
		);
		$this->assertSame(
			'/index.php/lostpassword/reset/form/xxx/alice',
			Owncloud::sanitizeUrl('/index.php/lostpassword/reset/form/Ab3dEf9GhIjKlMn0pQrS/alice')
		);
		$this->assertSame(
			'/index.php/lostpassword/set/xxx/alice?x=1',
			Owncloud::sanitizeUrl('/index.php/lostpassword/set/Ab3dEf9GhIjKlMn0pQrS/alice?x=1')
		);
		$this->assertSame('/index.php/lostpassword/email', Owncloud::sanitizeUrl('/index.php/lostpassword/email'));
	}

	public function testMicrosecondsLogTimestamp() {
		$config = \OC::$server->getConfig();
		# delete old logfile
		\unlink($config->getSystemValue('logfile'));

		# set format & write log line
		$config->setSystemValue('logdateformat', 'u');
		Owncloud::write('test', 'message', \OCP\Util::ERROR);
		
		# read log line
		$handle = @\fopen($config->getSystemValue('logfile'), 'r');
		$line = \fread($handle, 1000);
		\fclose($handle);
		
		# check timestamp has microseconds part
		$values = (array) \json_decode($line);
		$microseconds = $values['time'];
		$this->assertMatchesRegularExpression('/^\d{6}$/', $microseconds);
	}
}
