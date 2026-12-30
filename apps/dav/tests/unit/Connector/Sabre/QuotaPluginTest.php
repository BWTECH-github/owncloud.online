<?php
/**
 * @author Joas Schilling <coding@schilljs.com>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Vincent Petry <pvince81@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-12-30.
 * Changes:
 *   - targets that are not a folder of the own files
 *   - chunks sent through a public link: all pending chunks count, the real
 *     Content-Length is required, second check after the chunk is stored
 *   - Quota checks can be bypassed for chunked uploads via public links.
 */
namespace OCA\DAV\Tests\unit\Connector\Sabre;

use OCA\DAV\Connector\Sabre\Directory;
use OCA\DAV\Connector\Sabre\File;
use OCA\DAV\Connector\Sabre\Node;
use OCA\DAV\Connector\Sabre\QuotaPlugin;
use OCA\DAV\Upload\FutureFile;
use Sabre\DAV\Exception\InsufficientStorage;
use Sabre\DAV\INode;
use Sabre\DAV\SimpleCollection;
use Sabre\DAV\Tree;
use Sabre\DAV\Server;
use Sabre\HTTP\RequestInterface;
use Test\TestCase;
use OC\Files\View;
use OCP\Files\FileInfo;
use OCP\Files\StorageNotAvailableException;

/**
 * Copyright (c) 2013 Thomas Müller <thomas.mueller@tmit.eu>
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 */
class QuotaPluginTest extends TestCase {
	/** @var \Sabre\DAV\Server | \PHPUnit\Framework\MockObject\MockObject */
	private $server;

	/** @var \OCA\DAV\Connector\Sabre\QuotaPlugin | \PHPUnit\Framework\MockObject\MockObject */
	private $plugin;

	private function init($quota, $checkedPath = '') {
		$view = $this->buildFileViewMock($quota, $checkedPath);
		$this->server = new \Sabre\DAV\Server();
		$this->plugin = $this->getMockBuilder(QuotaPlugin::class)
			->setConstructorArgs([$view])
			->setMethods(['getFileChunking'])
			->getMock();
		$this->plugin->initialize($this->server);
	}

	/**
	 * @dataProvider lengthProvider
	 */
	public function testLength($expected, $headers) {
		$this->init(0);
		$this->plugin->expects($this->never())
			->method('getFileChunking');
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$length = $this->plugin->getLength();
		$this->assertEquals($expected, $length);
	}

	public function testUnavailableStorageIsNoMaintenance() {
		$view = $this->createMock(View::class);
		$view->method('free_space')->willThrowException(new StorageNotAvailableException('10.0.0.1: connection refused'));
		$this->expectException(\Sabre\DAV\Exception\ServiceUnavailable::class);
		$this->expectExceptionMessageMatches('/^Storage is temporarily not available$/');
		(new QuotaPlugin($view))->getFreeSpace('files/test.txt');
	}

	/**
	 * @dataProvider quotaOkayProvider
	 */
	public function testCheckQuota($quota, $headers) {
		$this->init($quota);
		$this->plugin->expects($this->never())
			->method('getFileChunking');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$result = $this->plugin->checkQuota('');
		$this->assertTrue($result);
	}

	/**
	 * @dataProvider quotaExceededProvider
	 */
	public function testCheckExceededQuota($quota, $headers) {
		$this->expectException(\Sabre\DAV\Exception\InsufficientStorage::class);

		$this->init($quota);
		$this->plugin->expects($this->never())
			->method('getFileChunking');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$this->plugin->checkQuota('');
	}

	/**
	 * @dataProvider quotaOkayProvider
	 */
	public function testCheckQuotaOnPath($quota, $headers) {
		$this->init($quota, 'sub/test.txt');
		$this->plugin->expects($this->never())
			->method('getFileChunking');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$result = $this->plugin->checkQuota('/sub/test.txt');
		$this->assertTrue($result);
	}

	public function quotaOkayProvider() {
		return [
			[1024, []],
			[1024, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[1024, ['CONTENT-LENGTH' => '512']],
			[1024, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
			// \OCP\Files\FileInfo::SPACE-UNKNOWN = -2
			[-2, []],
			[-2, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[-2, ['CONTENT-LENGTH' => '512']],
			[-2, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
			// \OCP\Files\FileInfo::SPACE-UNLIMITED = -3
			[-3, []],
			[-3, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[-3, ['CONTENT-LENGTH' => '512']],
			[-3, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
		];
	}

	public function quotaExceededProvider() {
		return [
			[1023, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[511, ['CONTENT-LENGTH' => '512']],
			[2047, ['OC-TOTAL-LENGTH' => '2048', 'CONTENT-LENGTH' => '1024']],
		];
	}

	public function lengthProvider() {
		return [
			[null, []],
			[1024, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[512, ['CONTENT-LENGTH' => '512']],
			[2048, ['OC-TOTAL-LENGTH' => '2048', 'CONTENT-LENGTH' => '1024']],
			[4096, ['OC-TOTAL-LENGTH' => '2048', 'X-EXPECTED-ENTITY-LENGTH' => '4096']],
			[null, ['X-EXPECTED-ENTITY-LENGTH' => 'A']],
			[null, ['CONTENT-LENGTH' => 'A']],
			[1024, ['OC-TOTAL-LENGTH' => 'A', 'CONTENT-LENGTH' => '1024']],
			[1024, ['OC-TOTAL-LENGTH' => 'A', 'X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[null, ['OC-TOTAL-LENGTH' => '2048', 'X-EXPECTED-ENTITY-LENGTH' => 'A']],
			[null, ['OC-TOTAL-LENGTH' => '2048', 'CONTENT-LENGTH' => 'A']],
		];
	}

	public function quotaChunkedOkProvider() {
		return [
			// OC-Total-Length present: $length is the announced total size of the whole
			// upload; remaining = total - already stored.
			[1024, 0, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
			[400, 128, ['OC-TOTAL-LENGTH' => '512', 'CONTENT-LENGTH' => '500']],
			// No OC-Total-Length: $length is only this one chunk's own size (e.g. the
			// legacy public-link web upload never sends OC-Total-Length). Cumulative size
			// (already stored chunks + this chunk) must still fit the quota.
			[1024, 0, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[1024, 0, ['CONTENT-LENGTH' => '512']],
			[1024, 128, ['X-EXPECTED-ENTITY-LENGTH' => '512']], // 128 + 512 = 640 <= 1024
			[1024, 128, ['CONTENT-LENGTH' => '512']],
			// \OCP\Files\FileInfo::SPACE-UNKNOWN = -2
			[-2, 0, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[-2, 0, ['CONTENT-LENGTH' => '512']],
			[-2, 0, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
			[-2, 128, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[-2, 128, ['CONTENT-LENGTH' => '512']],
			[-2, 128, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
			// \OCP\Files\FileInfo::SPACE-UNLIMITED = -3
			[-3, 0, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[-3, 0, ['CONTENT-LENGTH' => '512']],
			[-3, 0, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
			[-3, 128, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[-3, 128, ['CONTENT-LENGTH' => '512']],
			[-3, 128, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
		];
	}

	/**
	 * @dataProvider quotaChunkedOkProvider
	 */
	public function testCheckQuotaChunkedOk($quota, $chunkTotalSize, $headers) {
		$this->init($quota, 'sub/test.txt');

		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		$mockChunking->expects($this->once())
			->method('getCurrentSize')
			->will($this->returnValue($chunkTotalSize));
		// only consulted on the no-OC-Total-Length branch; not a retry of the same index
		$mockChunking->method('getChunkSize')
			->will($this->returnValue(0));

		$this->plugin->expects($this->once())
			->method('getFileChunking')
			->will($this->returnValue($mockChunking));

		$headers['OC-CHUNKED'] = 1;
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$result = $this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1');
		$this->assertTrue($result);
	}

	public function quotaChunkedFailProvider() {
		return [
			[400, 0, ['X-EXPECTED-ENTITY-LENGTH' => '1024']],
			[400, 0, ['CONTENT-LENGTH' => '512']],
			[400, 0, ['OC-TOTAL-LENGTH' => '1024', 'CONTENT-LENGTH' => '512']],
			// with existing chunks
			[380, 128, ['X-EXPECTED-ENTITY-LENGTH' => '512']],
			[380, 128, ['CONTENT-LENGTH' => '512']],
			[380, 128, ['OC-TOTAL-LENGTH' => '512', 'CONTENT-LENGTH' => '500']],
		];
	}

	/**
	 * @dataProvider quotaChunkedFailProvider
	 */
	public function testCheckQuotaChunkedFail($quota, $chunkTotalSize, $headers) {
		$this->expectException(\Sabre\DAV\Exception\InsufficientStorage::class);

		$this->init($quota, 'sub/test.txt');

		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		$mockChunking->expects($this->once())
			->method('getCurrentSize')
			->will($this->returnValue($chunkTotalSize));
		$mockChunking->method('getChunkSize')
			->will($this->returnValue(0));

		$this->plugin->expects($this->once())
			->method('getFileChunking')
			->will($this->returnValue($mockChunking));

		$headers['OC-CHUNKED'] = 1;
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1');
	}

	public function invalidChunkNameProvider() {
		return [
			// chunkcount far beyond the limit: the size check must not loop up to it
			['/sub/test.txt-chunking-12345-100000000000-0'],
			['/sub/test.txt-chunking-12345-3-3'],
			['/sub/test.txt-chunking-12345-0-0'],
			['/sub/test.txt'],
		];
	}

	/**
	 * @dataProvider invalidChunkNameProvider
	 */
	public function testCheckQuotaChunkedRejectsInvalidChunkNames($path) {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\InvalidChunkName::class);

		$this->init(1000, 'sub/test.txt');
		$this->plugin->expects($this->never())->method('getFileChunking');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '0']);
		$this->plugin->checkQuota($path);
	}

	/**
	 * Regression test for the public-link chunked-upload quota bypass: without
	 * OC-Total-Length, each chunk PUT only carries its own Content-Length. A naive
	 * "$length -= currentSize" check goes negative from the second chunk onward and
	 * never rejects again, letting an anonymous upload-enabled public link fill disk
	 * arbitrarily far past the share owner's quota. The cumulative check must catch
	 * this on the chunk that actually crosses the quota boundary.
	 */
	public function testCheckQuotaChunkedNoTotalLengthRejectsOnceCumulativeExceedsQuota() {
		$this->init(1000, 'sub/test.txt');

		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		// three chunks of 400 bytes each already stored when chunk 3 arrives
		$mockChunking->method('getCurrentSize')
			->willReturnOnConsecutiveCalls(0, 400, 800);
		$mockChunking->method('getChunkSize')
			->willReturn(0);

		$this->plugin->method('getFileChunking')
			->willReturn($mockChunking);

		$headers = ['CONTENT-LENGTH' => '400', 'OC-CHUNKED' => 1];
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);

		// chunk 1: 0 + 400 = 400 <= 1000 -> ok
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-0'));
		// chunk 2: 400 + 400 = 800 <= 1000 -> ok
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));
		// chunk 3: 800 + 400 = 1200 > 1000 -> must reject
		$this->expectException(\Sabre\DAV\Exception\InsufficientStorage::class);
		$this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-2');
	}

	/**
	 * A retried chunk (same index re-uploaded, e.g. after a connection drop) must not
	 * be double-counted against the cumulative total.
	 */
	public function testCheckQuotaChunkedNoTotalLengthRetrySameIndexNotDoubleCounted() {
		$this->init(1000, 'sub/test.txt');

		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		// index 1 was already stored with 300 bytes from a previous, partial attempt;
		// currentSize therefore already includes those 300 bytes.
		$mockChunking->method('getCurrentSize')
			->willReturn(700);
		$mockChunking->method('getChunkSize')
			->with('1')
			->willReturn(300);

		$this->plugin->method('getFileChunking')
			->willReturn($mockChunking);

		// retry of chunk index 1, now 500 bytes: 500 + 700 - 300 = 900 <= 1000 -> ok
		$headers = ['CONTENT-LENGTH' => '500', 'OC-CHUNKED' => 1];
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));
	}

	public function chunkHeaderValueProvider() {
		return [
			['0'],
			[''],
		];
	}

	/**
	 * File::put() legt einen Chunk ab, sobald der Kopf OC-Chunked da ist - auch
	 * leer oder mit "0". Die Prüfung muss dieselbe Frage stellen: Sonst gilt die
	 * Anfrage hier als gewöhnlicher Upload, und jeder Chunk wird nur für sich
	 * gegen den freien Platz gehalten.
	 *
	 * @dataProvider chunkHeaderValueProvider
	 */
	public function testChunkHeaderCountsWithAnyValue($headerValue) {
		$this->init(1000, 'sub/test.txt');

		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		$mockChunking->method('getCurrentSize')->willReturn(800);
		$mockChunking->method('getChunkSize')->willReturn(0);
		$this->plugin->expects($this->once())
			->method('getFileChunking')
			->willReturn($mockChunking);

		$headers = ['CONTENT-LENGTH' => '512', 'OC-CHUNKED' => $headerValue];
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);

		$this->expectException(InsufficientStorage::class);
		$this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1');
	}

	private function initPublic($freeSpace, $checkedPath = 'sub/test.txt') {
		$view = $this->buildFileViewMock($freeSpace, $checkedPath);
		$this->server = new \Sabre\DAV\Server();
		$this->plugin = $this->getMockBuilder(QuotaPlugin::class)
			->setConstructorArgs([$view, true])
			->setMethods(['getFileChunking'])
			->getMock();
		$this->plugin->initialize($this->server);
	}

	/**
	 * @param int|float $pending Summe im Zwischenspeicher laut Datei-Cache
	 * @param int|float|null $counted Summe der gezählten Dateien, null = wie $pending
	 * @param int $stored Größe des schon liegenden Chunks mit demselben Index
	 * @return \OC_FileChunking|\PHPUnit\Framework\MockObject\MockObject
	 */
	private function getPublicChunkingMock($pending, $counted = null, $stored = 0) {
		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		$mockChunking->method('getPendingSize')
			->willReturnCallback(function ($exact = false) use ($pending, $counted) {
				return ($exact && $counted !== null) ? $counted : $pending;
			});
		$mockChunking->method('getChunkSize')
			->with(1)
			->willReturn($stored);
		// die Summe der eigenen Übertragung ist für öffentliche Links kein Maß mehr
		$mockChunking->expects($this->never())->method('getCurrentSize');
		$this->plugin->method('getFileChunking')->willReturn($mockChunking);
		return $mockChunking;
	}

	public function publicChunkOkProvider() {
		return [
			'empty cache' => [1024, 0, ['CONTENT-LENGTH' => '512']],
			'fits exactly' => [1024, 512, ['CONTENT-LENGTH' => '512']],
			'announced sizes do not count' => [1024, 0, ['CONTENT-LENGTH' => '512', 'OC-TOTAL-LENGTH' => '4096', 'X-EXPECTED-ENTITY-LENGTH' => '4096']],
			'free space unknown' => [FileInfo::SPACE_UNKNOWN, 4096, ['CONTENT-LENGTH' => '512']],
			'free space unlimited' => [FileInfo::SPACE_UNLIMITED, 4096, ['CONTENT-LENGTH' => '512']],
		];
	}

	/**
	 * @dataProvider publicChunkOkProvider
	 */
	public function testPublicChunkOk($freeSpace, $pending, $headers) {
		$this->initPublic($freeSpace);
		$mockChunking = $this->getPublicChunkingMock($pending);
		$mockChunking->expects($this->never())->method('removeExpired');
		$mockChunking->expects($this->never())->method('cleanup');

		$headers['OC-CHUNKED'] = 1;
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));
		$this->assertTrue($this->server->emit('afterCreateFile', ['sub/test.txt-chunking-12345-3-1', $this->createMock(Directory::class)]));
	}

	public function publicChunkFailProvider() {
		return [
			'chunks of other transfers fill the space' => [1024, 1000, ['CONTENT-LENGTH' => '512']],
			'OC-Total-Length: 1' => [1024, 1000, ['CONTENT-LENGTH' => '512', 'OC-TOTAL-LENGTH' => '1']],
			'X-Expected-Entity-Length: 1' => [1024, 1000, ['CONTENT-LENGTH' => '512', 'X-EXPECTED-ENTITY-LENGTH' => '1']],
			'one byte too many' => [1024, 513, ['CONTENT-LENGTH' => '512']],
			'no space left' => [0, 0, ['CONTENT-LENGTH' => '0']],
			'space not computed' => [FileInfo::SPACE_NOT_COMPUTED, 0, ['CONTENT-LENGTH' => '512']],
		];
	}

	/**
	 * Chunks eines öffentlichen Links warten im Ordner cache/ des Besitzers, der
	 * nicht zum Kontingent zählt. Deshalb zählt alles, was dort wartet - nicht
	 * nur die Chunks derselben Übertragung -, und die Größenangaben des
	 * Aufrufers ändern daran nichts.
	 *
	 * @dataProvider publicChunkFailProvider
	 */
	public function testPublicChunkFail($freeSpace, $pending, $headers) {
		$this->initPublic($freeSpace);
		$mockChunking = $this->getPublicChunkingMock($pending);
		$mockChunking->expects($this->once())->method('removeExpired');
		$mockChunking->expects($this->once())->method('cleanup');

		$headers['OC-CHUNKED'] = 1;
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);

		$this->expectException(InsufficientStorage::class);
		$this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1');
	}

	public function publicChunkWithoutLengthProvider() {
		return [
			'no size at all' => [[]],
			'X-Expected-Entity-Length only' => [['X-EXPECTED-ENTITY-LENGTH' => '512']],
			'OC-Total-Length only' => [['OC-TOTAL-LENGTH' => '512']],
			'not a number' => [['CONTENT-LENGTH' => 'A']],
			'empty' => [['CONTENT-LENGTH' => '']],
			'negative' => [['CONTENT-LENGTH' => '-1']],
			'exponent' => [['CONTENT-LENGTH' => '1e3']],
		];
	}

	/**
	 * Ohne Content-Length (Transfer-Encoding: chunked) ist vor dem Schreiben
	 * nicht bekannt, wie groß der Chunk wird - auch nicht, wenn der Speicher
	 * seinen freien Platz nicht nennt.
	 *
	 * @dataProvider publicChunkWithoutLengthProvider
	 */
	public function testPublicChunkNeedsContentLength($headers) {
		$this->initPublic(FileInfo::SPACE_UNKNOWN);
		$this->plugin->expects($this->never())->method('getFileChunking');

		$headers['OC-CHUNKED'] = 1;
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);

		$this->expectException(\Sabre\DAV\Exception\LengthRequired::class);
		$this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1');
	}

	/**
	 * @dataProvider invalidChunkNameProvider
	 */
	public function testPublicChunkRejectsInvalidChunkNames($path) {
		$this->initPublic(1000);
		$this->plugin->expects($this->never())->method('getFileChunking');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '0']);

		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\InvalidChunkName::class);
		$this->plugin->checkQuota($path);
	}

	/**
	 * Abgelaufene Reste dürfen keinen neuen Upload blockieren: Wird der Platz
	 * knapp, werden sie zuerst entfernt, danach zählen die Dateien im Ordner.
	 */
	public function testPublicChunkRemovesExpiredChunksBeforeItRefuses() {
		$this->initPublic(1024);
		$mockChunking = $this->getPublicChunkingMock(1000, 100);
		$mockChunking->expects($this->once())->method('removeExpired');
		$mockChunking->expects($this->never())->method('cleanup');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '512']);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));
	}

	/**
	 * Ohne Kontingent ist der freie Platz der der Platte: Mit den entfernten
	 * Resten wächst er, also wird er danach neu gelesen.
	 */
	public function testPublicChunkReadsTheFreeSpaceAgainAfterRemovingExpiredChunks() {
		$view = $this->getMockBuilder(View::class)
			->setMethods(['free_space'])
			->setConstructorArgs([])
			->getMock();
		$view->expects($this->exactly(2))
			->method('free_space')
			->with($this->identicalTo('sub/test.txt'))
			->willReturnOnConsecutiveCalls(100, 4096);
		$this->server = new \Sabre\DAV\Server();
		$this->plugin = $this->getMockBuilder(QuotaPlugin::class)
			->setConstructorArgs([$view, true])
			->setMethods(['getFileChunking'])
			->getMock();
		$this->plugin->initialize($this->server);

		$mockChunking = $this->getPublicChunkingMock(2000, 0);
		$mockChunking->expects($this->once())->method('removeExpired');
		$mockChunking->expects($this->never())->method('cleanup');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '512']);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));
	}

	/**
	 * Ein wiederholter Chunk ersetzt den liegenden mit demselben Index und
	 * zählt deshalb nur mit dem, was er mehr braucht.
	 */
	public function testPublicChunkRetryReplacesTheStoredChunk() {
		$this->initPublic(1024);
		// 512 + 900 - 400 = 1012 <= 1024
		$mockChunking = $this->getPublicChunkingMock(900, null, 400);
		$mockChunking->expects($this->never())->method('removeExpired');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '512']);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));
	}

	/**
	 * Die Prüfung vor dem Schreiben sieht nur, was schon fertig im Ordner
	 * liegt. Gleichzeitige Anfragen bestehen sie alle. Liegt der Chunk, muss
	 * deshalb noch immer alles in den Platz passen, der vorher frei war.
	 */
	public function testPublicChunkIsDroppedWhenOtherRequestsFilledTheSpaceMeanwhile() {
		$this->initPublic(1024);
		$pending = 0;
		$stored = 0;
		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		$mockChunking->method('getPendingSize')->willReturnCallback(function () use (&$pending) {
			return $pending;
		});
		$mockChunking->method('getChunkSize')->willReturnCallback(function () use (&$stored) {
			return $stored;
		});
		$mockChunking->expects($this->once())->method('cleanup');
		$this->plugin->method('getFileChunking')->willReturn($mockChunking);

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '512']);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));

		// der eigene Chunk liegt, drei gleichzeitige Anfragen haben ihre ebenfalls abgelegt
		$stored = 512;
		$pending = 2048;
		$this->expectException(InsufficientStorage::class);
		$this->server->emit('afterCreateFile', ['sub/test.txt-chunking-12345-3-1', $this->createMock(Directory::class)]);
	}

	public function testPublicChunkStaysWhenEverythingStillFits() {
		$this->initPublic(1024);
		$pending = 256;
		$stored = 0;
		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		$mockChunking->method('getPendingSize')->willReturnCallback(function () use (&$pending) {
			return $pending;
		});
		$mockChunking->method('getChunkSize')->willReturnCallback(function () use (&$stored) {
			return $stored;
		});
		$mockChunking->expects($this->never())->method('cleanup');
		$this->plugin->method('getFileChunking')->willReturn($mockChunking);

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '512']);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));

		$stored = 512;
		$pending = 1024;
		$this->assertTrue($this->server->emit('afterCreateFile', ['sub/test.txt-chunking-12345-3-1', $this->createMock(Directory::class)]));
	}

	/**
	 * Mit dem letzten Chunk ist die Datei zusammengesetzt und liegt im
	 * Kontingent. Was dann noch von anderen wartet, darf diese Anfrage nicht
	 * mehr scheitern lassen.
	 */
	public function testPublicChunkIsNotCheckedAgainAfterTheFileWasAssembled() {
		$this->initPublic(1024);
		$pending = 0;
		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		$mockChunking->method('getPendingSize')->willReturnCallback(function () use (&$pending) {
			return $pending;
		});
		// nach dem Zusammensetzen gibt es den Chunk nicht mehr
		$mockChunking->method('getChunkSize')->willReturn(0);
		$mockChunking->expects($this->never())->method('cleanup');
		$this->plugin->method('getFileChunking')->willReturn($mockChunking);

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '512']);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));

		$pending = 4096;
		$this->assertTrue($this->server->emit('afterCreateFile', ['sub/test.txt-chunking-12345-3-1', $this->createMock(Directory::class)]));
	}

	/**
	 * Angemeldete Nutzer laden weiter wie bisher: Es zählt die eigene
	 * Übertragung, eine Content-Length ist nicht nötig, nach dem Schreiben wird
	 * nichts geprüft.
	 */
	public function testChunksOfSignedInUsersAreCheckedAsBefore() {
		$this->init(1024, 'sub/test.txt');
		$mockChunking = $this->getMockBuilder(\OC_FileChunking::class)
			->disableOriginalConstructor()
			->getMock();
		$mockChunking->expects($this->once())->method('getCurrentSize')->willReturn(256);
		$mockChunking->method('getChunkSize')->willReturn(0);
		$mockChunking->expects($this->never())->method('getPendingSize');
		$mockChunking->expects($this->never())->method('removeExpired');
		$mockChunking->expects($this->never())->method('cleanup');
		$this->plugin->method('getFileChunking')->willReturn($mockChunking);

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1, 'CONTENT-LENGTH' => '512']);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-1'));
		$this->assertTrue($this->server->emit('afterCreateFile', ['sub/test.txt-chunking-12345-3-1', $this->createMock(Directory::class)]));

		// ohne jede Größenangabe gibt es weiter keine Prüfung und keinen Fehler
		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', ['OC-CHUNKED' => 1]);
		$this->assertTrue($this->plugin->checkQuota('/sub/test.txt-chunking-12345-3-2'));
	}

	/**
	 * Gewöhnliche Uploads über einen öffentlichen Link landen im Kontingent
	 * und werden wie bisher geprüft - auch ohne Content-Length.
	 *
	 * @dataProvider quotaOkayProvider
	 */
	public function testPlainUploadThroughPublicLinkIsCheckedAsBefore($quota, $headers) {
		$this->initPublic($quota, '');
		$this->plugin->expects($this->never())->method('getFileChunking');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$this->assertTrue($this->plugin->checkQuota(''));
	}

	/**
	 * @dataProvider quotaExceededProvider
	 */
	public function testPlainUploadThroughPublicLinkFailsAsBefore($quota, $headers) {
		$this->initPublic($quota, '');
		$this->plugin->expects($this->never())->method('getFileChunking');

		$this->server->httpRequest = new \Sabre\HTTP\Request('', '', $headers);
		$this->expectException(InsufficientStorage::class);
		$this->plugin->checkQuota('');
	}

	private function buildFileViewMock($quota, $checkedPath) {
		// mock file systen
		$view = $this->getMockBuilder(View::class)
			->setMethods(['free_space'])
			->setConstructorArgs([])
			->getMock();
		$view->expects($this->any())
			->method('free_space')
			->with($this->identicalTo($checkedPath))
			->will($this->returnValue($quota));

		return $view;
	}

	public function pathDataProvider() {
		$node = $this->createMock(File::class);
		$node->method('getPath')->willReturn('/test/sub/test.txt');

		$parentNode = $this->createMock(Directory::class);
		$parentNode->method('getPath')->willReturn('/test/sub');

		return [
			['beforeWriteContent', ['/files/user0/test/sub/test.txt', $node, null, false], '/test/sub/test.txt'],
			['beforeCreateFile', ['/files/user0/test/sub/test.txt', null, $parentNode, false], '/test/sub/test.txt'],
		];
	}

	/**
	 * @dataProvider pathDataProvider
	 */
	public function testPath($event, $eventArgs, $expectedPath) {
		$plugin = $this->getMockBuilder(QuotaPlugin::class)
			->setConstructorArgs([null])
			->setMethods(['getFileChunking', 'checkQuota'])
			->getMock();

		$server = new \Sabre\DAV\Server();
		$plugin->initialize($server);

		$plugin->expects($this->once())
			->method('checkQuota')
			->with($expectedPath);

		$server->emit($event, $eventArgs);
	}

	public function testPathBeforeModeTargetExists() {
		$plugin = $this->getMockBuilder(QuotaPlugin::class)
			->setConstructorArgs([null])
			->setMethods(['getFileChunking', 'checkQuota'])
			->getMock();

		$server = new \Sabre\DAV\Server();
		$server->tree = $this->createMock(Tree::class);

		$source = '/uploads/chunking-1/.file';
		$destination = '/files/user0/test/sub/test.txt';

		$sourceNode = $this->createMock(FutureFile::class);
		$sourceNode->method('getSize')->willReturn(12345);

		$destinationNode = $this->createMock(File::class);
		$destinationNode->method('getPath')->willReturn('/test/sub/test.txt');

		$server->tree->method('nodeExists')
			->with($destination)
			->willReturn(true);
		$server->tree->method('getNodeForPath')
			->will($this->returnValueMap([
				[$source, $sourceNode],
				[$destination, $destinationNode],
			]));

		$plugin->initialize($server);
		$plugin->expects($this->once())
			->method('checkQuota')
			->with('/test/sub/test.txt', 12345);

		$server->emit('beforeMove', [$source, $destination]);
	}

	public function testPathBeforeModeTargetDoesNotExists() {
		$plugin = $this->getMockBuilder(QuotaPlugin::class)
			->setConstructorArgs([null])
			->setMethods(['getFileChunking', 'checkQuota'])
			->getMock();

		$server = new \Sabre\DAV\Server();
		$server->tree = $this->createMock(Tree::class);

		$source = '/uploads/chunking-1/.file';
		$destination = '/files/user0/test/sub/test.txt';

		$sourceNode = $this->createMock(FutureFile::class);
		$sourceNode->method('getSize')->willReturn(12345);

		$parentDestinationNode = $this->createMock(Directory::class);
		$parentDestinationNode->method('getPath')->willReturn('/test/sub');

		$server->tree->method('nodeExists')
			->with($destination)
			->willReturn(false);
		$server->tree->method('getNodeForPath')
			->will($this->returnValueMap([
				[$source, $sourceNode],
				['/files/user0/test/sub', $parentDestinationNode],
			]));

		$plugin->initialize($server);
		$plugin->expects($this->once())
			->method('checkQuota')
			->with('/test/sub', 12345);

		$server->emit('beforeMove', [$source, $destination]);
	}

	public function handleBeforeCopyProvider() {
		return [
			['/files/admin/path/to/text.txt', 4096, '/files/admin/newpath/text.txt', 4096, true, 5120],  // overwrite existing file
			['/files/admin/path/to/text.txt', 4096, '/files/admin/newpath/text.txt', 4096, false, 5120],  // copy to new location
			['/files/admin/path/to/text.txt', 12000, '/files/admin/newpath/text.txt', 10240, true, 5120],  // has enough space for the extra size (12000 - 10240)
			['/files/admin/path/to/text.txt', 40960, '/files/admin/newpath/text.txt', 4096, true, FileInfo::SPACE_UNKNOWN],  // unknown free space
			['/files/admin/path/to/text.txt', 40960, '/files/admin/newpath/text.txt', 4096, false, FileInfo::SPACE_UNKNOWN],  // unknown free space
			['/files/admin/path/to/text.txt', 40960, '/files/admin/newpath/text.txt', 4096, true, FileInfo::SPACE_UNLIMITED],  // unlimited free space
			['/files/admin/path/to/text.txt', 40960, '/files/admin/newpath/text.txt', 4096, false, FileInfo::SPACE_UNLIMITED],  // unlimited free space
		];
	}

	/**
	 * @dataProvider handleBeforeCopyProvider
	 */
	public function testHandleBeforeCopy($requestPath, $requestSize, $destinationPath, $destinationSize, $destinationExists, $freeSize) {
		$view = $this->createMock(View::class);
		$plugin = new QuotaPlugin($view);

		$server = $this->createMock(Server::class);
		$server->tree = $this->createMock(Tree::class);
		$server->httpRequest = $this->createMock(RequestInterface::class);
		$server->httpRequest->method('getMethod')->willReturn('COPY');

		$server->httpRequest->method('getPath')->willReturn($requestPath);

		$node = $this->createMock(Node::class);
		$node->method('getSize')->willReturn($requestSize);

		$destinationNode = $this->createMock(Node::class);
		$destinationNode->method('getSize')->willReturn($destinationSize);
		$destinationNode->method('getPath')->willReturn($destinationPath);

		$parentDestinationNode = $this->createMock(Node::class);
		$parentDestinationNode->method('getPath')->willReturn(\dirname($destinationPath));

		$server->tree->method('getNodeForPath')
			->will($this->returnValueMap([
				[$requestPath, $node],
				[$destinationPath, $destinationNode],
				[\dirname($destinationPath), $parentDestinationNode],
			]));

		$server->tree->method('nodeExists')
			->will($this->returnValueMap([
				[$requestPath, true],
				[$destinationPath, $destinationExists],
			]));

		$view->method('free_space')
			->will($this->returnValueMap([
				[\ltrim($destinationPath, '/'), $freeSize],
				[\ltrim(\dirname($destinationPath), '/'), $freeSize],
			]));

		$plugin->initialize($server);
		$this->assertTrue($plugin->handleBeforeCopy($requestPath, $destinationPath));
	}

	public function providesSourcesForForeignTargets() {
		$file = $this->createMock(File::class);
		$file->method('getSize')->willReturn(10);
		$chunks = $this->createMock(FutureFile::class);
		$chunks->method('getSize')->willReturn(10);
		return [
			'copy a file' => ['handleBeforeCopy', $file],
			'move a file' => ['handleBeforeMove', $file],
			'move an assembled upload' => ['handleBeforeMove', $chunks],
		];
	}

	/**
	 * Der Ordner eines anderen Kontos ist für DAV eine leere SimpleCollection
	 * ohne Pfad und Kontingent. Er lehnt neue Dateien selbst ab.
	 *
	 * @dataProvider providesSourcesForForeignTargets
	 */
	public function testTargetOutsideOfTheOwnFiles(string $method, INode $source) {
		$view = $this->createMock(View::class);
		$view->expects($this->never())->method('free_space');
		$server = $this->createMock(Server::class);
		$server->tree = $this->createMock(Tree::class);
		$server->tree->method('getNodeForPath')->willReturnMap([
			['files/alice/a.txt', $source],
			['files/bob', new SimpleCollection('bob')],
		]);
		$server->tree->method('nodeExists')->willReturn(false);
		$plugin = new QuotaPlugin($view);
		$plugin->initialize($server);

		$this->assertNotFalse($plugin->$method('files/alice/a.txt', 'files/bob/a.txt'));
	}

	public function handleBeforeCopyExceptionProvider() {
		return [
			['/files/admin/path/to/text.txt', 12000, '/files/admin/newpath/text.txt', 10240, false, 5120],  // copied without enough space
			['/files/admin/path/to/text.txt', 17000, '/files/admin/newpath/text.txt', 10240, true, 5120],  // overwrite without extra space
		];
	}

	/**
	 * @dataProvider handleBeforeCopyExceptionProvider
	 */
	public function testHandleBeforeCopyException($requestPath, $requestSize, $destinationPath, $destinationSize, $destinationExists, $freeSize) {
		$this->expectException(InsufficientStorage::class);

		$view = $this->createMock(View::class);
		$plugin = new QuotaPlugin($view);

		$server = $this->createMock(Server::class);
		$server->tree = $this->createMock(Tree::class);
		$server->httpRequest = $this->createMock(RequestInterface::class);
		$server->httpRequest->method('getMethod')->willReturn('COPY');

		$server->httpRequest->method('getPath')->willReturn($requestPath);

		$node = $this->createMock(Node::class);
		$node->method('getSize')->willReturn($requestSize);

		$destinationNode = $this->createMock(Node::class);
		$destinationNode->method('getSize')->willReturn($destinationSize);
		$destinationNode->method('getPath')->willReturn($destinationPath);

		$parentDestinationNode = $this->createMock(Node::class);
		$parentDestinationNode->method('getPath')->willReturn(\dirname($destinationPath));

		$server->tree->method('getNodeForPath')
			->will($this->returnValueMap([
				[$requestPath, $node],
				[$destinationPath, $destinationNode],
				[\dirname($destinationPath), $parentDestinationNode],
			]));

		$server->tree->method('nodeExists')
			->will($this->returnValueMap([
				[$requestPath, true],
				[$destinationPath, $destinationExists],
			]));

		$view->method('free_space')
			->will($this->returnValueMap([
				[\ltrim($destinationPath, '/'), $freeSize],
				[\ltrim(\dirname($destinationPath), '/'), $freeSize],
			]));

		$plugin->initialize($server);
		$plugin->handleBeforeCopy($requestPath, $destinationPath);
	}
}
