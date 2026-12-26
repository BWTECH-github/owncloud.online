<?php
/**
 * Copyright (c) 2015 Lukas Reschke <lukas@owncloud.com>
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 */

namespace Test\Security;

use OC\Security\TrustedDomainHelper;
use OCP\IConfig;
use Test\TestCase;

/**
 * Class TrustedDomainHelperTest
 */
class TrustedDomainHelperTest extends TestCase {
	/** @var IConfig */
	protected $config;

	protected function setUp(): void {
		parent::setUp();

		$this->config = $this->getMockBuilder(IConfig::class)->getMock();
	}

	public function testIsUrlTrusted(): void {
		$trustedHostTestList = [
			'host.one.test',
			'host.two.test',
			'[1fff:0:a88:85a3::ac1f]',
			'host.three.test:443',
		];
		$this->config
			->method('getSystemValue')
			->with('trusted_domains')
			->willReturn($trustedHostTestList);

		$trustedDomainHelper = new TrustedDomainHelper($this->config);
		$this->assertTrue($trustedDomainHelper->isUrlTrusted("http://host.one.test/index.php/s/123456"));
		$this->assertTrue($trustedDomainHelper->isUrlTrusted("http://host.one.test:1234/index.php/s/123456"));
		$this->assertTrue($trustedDomainHelper->isUrlTrusted("http://host.three.test:443/index.php/s/123456"));
		$this->assertFalse($trustedDomainHelper->isUrlTrusted(""));
		$this->assertTrue($trustedDomainHelper->isUrlTrusted("HTTPS://host.two.test/s/123456?path=/%C3%A4#x"));
		$this->assertTrue($trustedDomainHelper->isUrlTrusted("https://[1fff:0:a88:85a3::ac1f]/s/123456"));
	}

	public function untrustedUrls(): array {
		return [
			'other host' => ['https://evil.test/s/123456'],
			'user name in front of another host' => ['https://host.one.test@evil.test/s/123456'],
			'user name in front of the host' => ['https://evil.test@host.one.test/s/123456'],
			'empty user name' => ['https://@host.one.test/s/123456'],
			'password' => ['https://a:b@host.one.test/s/123456'],
			'backslash, a slash for browsers' => ['https://evil.test\\@host.one.test/s/123456'],
			'backslash in the path' => ['https://host.one.test/\\evil.test/123456'],
			'line break' => ["https://host.one.test/s/\nhttps://evil.test/123456"],
			'tab, removed by browsers' => ["https://host.one.test\t.evil.test/s/123456"],
			'space' => ['https://host.one.test/s/ https://evil.test/123456'],
			'null byte' => ["https://host.one.test/s/123456\0"],
			'no scheme' => ['//host.one.test/s/123456'],
			'script' => ['javascript://host.one.test/%0Aalert(1)/123456'],
			'other scheme' => ['ftp://host.one.test/s/123456'],
			'no host' => ['https:///s/123456'],
		];
	}

	/**
	 * @dataProvider untrustedUrls
	 */
	public function testIsUrlTrustedRefusesWhatBrowsersReadDifferently(string $url): void {
		$this->config->method('getSystemValue')->with('trusted_domains')->willReturn(['host.one.test']);
		$this->assertFalse((new TrustedDomainHelper($this->config))->isUrlTrusted($url));
	}

	/**
	 * @dataProvider trustedDomainDataProvider
	 */
	public function testIsTrustedDomain($trustedDomains, string $testDomain, bool $result): void {
		$this->config->expects($this->once())
			->method('getSystemValue')
			->with('trusted_domains')
			->willReturn($trustedDomains);

		$trustedDomainHelper = new TrustedDomainHelper($this->config);
		$this->assertEquals($result, $trustedDomainHelper->isTrustedDomain($testDomain));
	}

	public function trustedDomainDataProvider(): array {
		$trustedHostTestList = [
			'host.one.test',
			'host.two.test',
			'[1fff:0:a88:85a3::ac1f]',
			'host.three.test:443',
		];
		return [
			// empty defaults to false with 8.1
			[null, 'host.one.test:8080', false],
			['', 'host.one.test:8080', false],
			[[], 'host.one.test:8080', false],
			// trust list when defined
			[$trustedHostTestList, 'host.two.test:8080', true],
			[$trustedHostTestList, 'host.two.test:9999', true],
			[$trustedHostTestList, 'host.three.test:8080', false],
			[$trustedHostTestList, 'host.two.test:8080:aa:222', false],
			[$trustedHostTestList, '[1fff:0:a88:85a3::ac1f]', true],
			[$trustedHostTestList, '[1fff:0:a88:85a3::ac1f]:801', true],
			[$trustedHostTestList, '[1fff:0:a88:85a3::ac1f]:801:34', false],
			[$trustedHostTestList, 'host.three.test:443', true],
			[$trustedHostTestList, 'host.three.test:80', false],
			[$trustedHostTestList, 'host.three.test', false],
			// trust localhost regardless of trust list
			[$trustedHostTestList, 'localhost', true],
			[$trustedHostTestList, 'localhost:8080', true],
			[$trustedHostTestList, '127.0.0.1', true],
			[$trustedHostTestList, '127.0.0.1:8080', true],
			// do not trust invalid localhosts
			[$trustedHostTestList, 'localhost:1:2', false],
			[$trustedHostTestList, 'localhost: evil.host', false],
			// do not trust casting
			[[1], '1', false],
		];
	}
}
