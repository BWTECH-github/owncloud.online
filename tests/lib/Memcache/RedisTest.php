<?php

/**
 * Copyright (c) 2013 Robin Appelman <icewind@owncloud.com>
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-03-16.
 * Changes:
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - php8.3 (#41449)
 */

namespace Test\Memcache;

class RedisTest extends Cache {
	public static function setUpBeforeClass(): void {
		parent::setUpBeforeClass();

		if (!\OC\Memcache\Redis::isAvailable()) {
			self::markTestSkipped('The redis extension is not available.');
		}
		
		try {
			$instance = new \OC\Memcache\Redis(self::getUniqueID());
			$instance->set(self::getUniqueID(), self::getUniqueID());
		} catch (\RedisException $ex) {
			self::markTestSkipped('redis server seems to be down.');
		}
	}

	protected function setUp(): void {
		parent::setUp();
		$this->instance = new \OC\Memcache\Redis(self::getUniqueID());
	}

	/**
	 * add() mit Lebensdauer: Der Schlüssel muss sie auch bekommen. Mit SETNX
	 * allein blieben Zähler mit Zeitfenster für immer in Redis liegen. Gefragt
	 * wird Redis selbst - ein Test, der auf das Ablaufen wartet, hinge an der Uhr.
	 */
	public function testAddWithLifetimeGivesTheKeyItsLifetime(): void {
		$redis = \OC::$server->getGetRedisFactory()->getInstance();
		$key = $this->instance->getPrefix() . 'counter';

		$this->assertTrue($this->instance->add('counter', 0, 120));
		$this->assertGreaterThan(0, $redis->ttl($key));
		$this->assertLessThanOrEqual(120, $redis->ttl($key));

		$this->assertFalse($this->instance->add('counter', 5, 120), 'a second add must not replace the value');
		$this->assertSame(2, $this->instance->inc('counter', 2), 'the value stays a number');
		$this->assertGreaterThan(0, $redis->ttl($key), 'counting must not remove the lifetime');
	}

	public function testAddWithoutLifetimeDoesNotExpire(): void {
		$redis = \OC::$server->getGetRedisFactory()->getInstance();

		$this->assertTrue($this->instance->add('permanent', 'value'));
		$this->assertFalse($this->instance->add('permanent', 'other'));
		$this->assertSame('value', $this->instance->get('permanent'));
		$this->assertSame(-1, $redis->ttl($this->instance->getPrefix() . 'permanent'));
	}
}
