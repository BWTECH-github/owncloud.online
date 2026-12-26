<?php
/**
 * Copyright (c) 2014 Thomas Müller <thomas.mueller@tmit.eu>
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-03-16.
 * Changes:
 *   - PHP 8.4 compatibility and owncloud.online design integration
 */

namespace Test;

use OC\AppFramework\Http\Request;
use OC\Log;
use OC\User\AccountMapper;
use OC\User\Manager;
use OC\User\SyncService;
use OCP\IConfig;
use OCP\ILogger;
use OCP\IUserSession;
use OCP\Util;
use OCP\Util\UserSearch;
use PHPUnit\Framework\MockObject\MockObject;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;
use Symfony\Component\EventDispatcher\EventDispatcher;
use Symfony\Component\EventDispatcher\GenericEvent;
use OC\SystemConfig;

class LoggerTest extends TestCase {
	/** @var ILogger */
	private $logger;
	private static array $logs = [];

	/** @var IConfig | MockObject */
	private $config;

	/** @var EventDispatcherInterface | MockObject */
	private $eventDispatcher;

	public function providesCreateSessionToken(): array {
		return [
			[new Request(), 'carlos', 'carlos', 'myCarlos']
		];
	}

	protected function setUp(): void {
		parent::setUp();

		self::$logs = [];
		$this->config = $this->getMockBuilder(
			SystemConfig::class
		)
			->disableOriginalConstructor()
			->getMock();
		$this->eventDispatcher = new EventDispatcher();
		$this->logger = new Log(__CLASS__, $this->config, null, $this->eventDispatcher);
	}

	protected function tearDown(): void {
		$this->restoreService('Request');
		parent::tearDown();
	}

	public function testInterpolation(): void {
		$logger = $this->logger;
		$logger->warning('{Message {nothing} {user} {foo.bar} a}', ['user' => 'Bob', 'foo.bar' => 'Bar']);

		$expected = '{Message {nothing} Bob Bar a}';
		$this->assertEquals($expected, $this->getLogs()[0]['message']);
	}

	public function testAppCondition(): void {
		$this->config
			->method('getValue')
			->will(($this->returnValueMap([
				['loglevel', Util::WARN, Util::WARN],
				['log.condition', [], ['apps' => ['files']]]
			])));
		$logger = $this->logger;

		$logger->info('Don\'t display info messages');
		$logger->info('Show info messages of files app', ['app' => 'files']);
		$logger->warning('Show warning messages of other apps');

		$expected = [
			[
				'app' => 'files',
				'message' => 'Show info messages of files app',
				'level' => 1,
				'logConditionFile' => null

			],
			[
				'app' => 'no app in context',
				'message' => 'Show warning messages of other apps',
				'level' => 2,
				'logConditionFile' => null
			],
		];
		$this->assertEquals($expected, $this->getLogs());
	}

	public function testAppLogCondition(): void {
		$this->config
			->method('getValue')
			->will(($this->returnValueMap([
				['loglevel', Util::WARN, Util::WARN],
				['log.conditions', [], [['apps' => ['files'], 'logfile' => '/tmp/test.log', 'shared_secret' => '0xdeadbeef']]]
			])));
		$logger = $this->logger;

		$logger->info('Don\'t display info messages');
		$logger->info('Show info messages of files app', ['app' => 'files']);

		$expected = [
			[
				'app' => 'files',
				'message' => 'Show info messages of files app',
				'level' => 1,
				'logConditionFile' => '/tmp/test.log'
			],
		];
		$this->assertEquals($expected, $this->getLogs());
	}

	public function testLogConditionWithSecret(): void {
		$config = $this->createMock(IConfig::class);
		$config->method('getSystemValue')->willReturn('');
		$r = new Request([
			'method' => 'PUT',
			'server' => [
				'CONTENT_TYPE' => 'image/png',
				'CONTENT_LENGTH' => 123,
				'REQUEST_URI' => '/remote.php/dav/files/admin/welcome.txt?log_secret=0xdeadbeef',
				'SCRIPT_NAME' => 'remote.php'
			],
		], null, $config);
		# access the content once - simulates that the request was already processed
		$r->getParam('put');
		$this->overwriteService('Request', $r);

		$this->config
			->method('getValue')
			->will(($this->returnValueMap([
				['loglevel', Util::WARN, Util::WARN],
				['log.conditions', [], [['logfile' => '/tmp/test.log', 'shared_secret' => '0xdeadbeef']]]
			])));
		$logger = $this->logger;

		$logger->info('Message 1');

		$expected = [
			['app' => 'no app in context',
				'message' => 'Message 1',
				'level' => 1,
				'logConditionFile' => '/tmp/test.log'
			],
		];
		$this->assertEquals($expected, $this->getLogs());
	}

	public function testNullUserSession(): void {
		$userSession = $this->createMock(IUserSession::class);
		$userSession
			->method('getUser')
			->willReturn(null);
		$this->config
			->method('getValue')
			->willReturnMap([
				['loglevel', Util::WARN, Util::WARN],
				['log.conditions', [], [['users' => ['foo'], 'apps' => ['files'], 'logfile' => '/tmp/test.log']]]
			]);
		$logger = $this->logger;

		$logger->warning('No user -> no condition.');

		$expected = [
			[
				'app' => 'no app in context',
				'message' => 'No user -> no condition.',
				'level' => 2,
				'logConditionFile' => null
			],
		];
		$this->assertEquals($expected, $this->getLogs());
	}

	private function getLogs(): array {
		return self::$logs;
	}

	public static function write($app, $message, $level, $logConditionFile): void {
		self::$logs[] = compact('app', 'message', 'level', 'logConditionFile');
	}

	public static function writeExtra($app, $message, $level, $logConditionFile, $extraFields): void {
		self::$logs[] = compact('app', 'message', 'level', 'logConditionFile', 'extraFields');
	}

	public function userAndPasswordData(): array {
		return [
			['abc', 'def'],
			['mySpecialUsername', 'MySuperSecretPassword'],
			['my-user', '324324()#ä234'],
			['my-user', ')qwer'],
			['my-user', 'qwer)asdf'],
			['my-user', 'qwer)'],
			['my-user', '(qwer'],
			['my-user', 'qwer(asdf'],
			['my-user', 'qwer('],
		];
	}

	/**
	 * @dataProvider userAndPasswordData
	 */
	public function testDetectlogin($user, $password): void {
		$e = new \Exception('test');
		$this->logger->logException($e);

		$logLines = $this->getLogs();
		foreach ($logLines as $logLine) {
			$logMessage = $logLine['message'];
			$this->assertStringNotContainsString($user, $logMessage);
			$this->assertStringNotContainsString($password, $logMessage);
			$this->assertStringContainsString(
				'login(*** sensitive parameters replaced ***)',
				$logMessage
			);
		}
	}

	/**
	 * @dataProvider userAndPasswordData
	 */
	public function testDetectcheckPassword($user, $password): void {
		$e = new \Exception('test');
		$this->logger->logException($e);
		$logLines = $this->getLogs();

		foreach ($logLines as $logLine) {
			$logMessage = $logLine['message'];
			$this->assertStringNotContainsString($user, $logMessage);
			$this->assertStringNotContainsString($password, $logMessage);
			$this->assertStringContainsString(
				'checkPassword(*** sensitive parameters replaced ***)',
				$logMessage
			);
		}
	}

	/**
	 * @dataProvider userAndPasswordData
	 */
	public function testDetectvalidateUserPass($user, $password): void {
		$e = new \Exception('test');
		$this->logger->logException($e);
		$logLines = $this->getLogs();

		foreach ($logLines as $logLine) {
			$logLine = $logLine['message'];
			$this->assertStringNotContainsString($user, $logLine);
			$this->assertStringNotContainsString($password, $logLine);
			$this->assertStringContainsString(
				'validateUserPass(*** sensitive parameters replaced ***)',
				$logLine
			);
		}
	}

	/**
	 * @dataProvider userAndPasswordData
	 */
	public function testDetecttryLogin($user, $password): void {
		$e = new \Exception('test');
		$this->logger->logException($e);
		$logLines = $this->getLogs();

		foreach ($logLines as $logLine) {
			$logLine = $logLine['message'];
			$this->assertStringNotContainsString($user, $logLine);
			$this->assertStringNotContainsString($password, $logLine);
			$this->assertStringContainsString(
				'tryLogin(*** sensitive parameters replaced ***)',
				$logLine
			);
		}
	}

	/**
	 * @dataProvider userAndPasswordData
	 */
	public function testDetectloginWithPassword($user, $password): void {
		$e = new \Exception('test');
		$this->logger->logException($e);
		$logLines = $this->getLogs();

		foreach ($logLines as $logLine) {
			$logLine = $logLine['message'];
			$this->assertStringNotContainsString($user, $logLine);
			$this->assertStringNotContainsString($password, $logLine);
			$this->assertStringContainsString(
				'loginWithPassword(*** sensitive parameters replaced ***)',
				$logLine
			);
		}
	}

	/**
	 * @dataProvider providesCreateSessionToken
	 */
	public function testDetectcreateSessionToken($request, $uid, $loginName, $password): void {
		$e = new \Exception('test');
		$this->logger->logException($e);
		$logLines = $this->getLogs();

		foreach ($logLines as $logLine) {
			$logMessage = $logLine['message'];
			$this->assertStringNotContainsString($uid, $logMessage);
			$this->assertStringNotContainsString($loginName, $logMessage);
			$this->assertStringNotContainsString($password, $logMessage);
			$this->assertStringContainsString(
				'createSessionToken(*** sensitive parameters replaced ***)',
				$logMessage
			);
		}
	}

	/**
	 * Session::checkAppPassword() bekommt das App-Passwort als Parameter.
	 *
	 * @dataProvider userAndPasswordData
	 */
	public function testDetectcheckAppPassword($user, $password): void {
		$this->assertSensitiveParametersReplaced('checkAppPassword', [$user, $password]);
	}

	/**
	 * Session::isStoredPasswordValid() bekommt App-Passwort oder Sitzungskennung als Parameter.
	 *
	 * @dataProvider userAndPasswordData
	 */
	public function testDetectisStoredPasswordValid($user, $password): void {
		$this->assertSensitiveParametersReplaced('isStoredPasswordValid', [$user, $password]);
	}

	/**
	 * Session::checkClientCredential() bekommt die Sitzungskennung als Parameter.
	 *
	 * @dataProvider userAndPasswordData
	 */
	public function testDetectcheckClientCredential($user, $password): void {
		$this->assertSensitiveParametersReplaced('checkClientCredential', [$user, $password]);
	}

	/**
	 * Protokolliert eine hier ausgelöste Ausnahme (ihr Stack nennt die aufrufende
	 * Testmethode samt Parametern) und prüft, dass deren Werte ersetzt sind.
	 *
	 * @param string $method
	 * @param string[] $secrets
	 */
	private function assertSensitiveParametersReplaced(string $method, array $secrets): void {
		$e = new \Exception('test');
		$this->logger->logException($e);

		foreach ($this->getLogs() as $logLine) {
			foreach ($secrets as $secret) {
				$this->assertStringNotContainsString($secret, $logLine['message']);
			}
			$this->assertStringContainsString("$method(*** sensitive parameters replaced ***)", $logLine['message']);
		}
	}

	/**
	 * Zeilen, wie PHP sie in einen Stapelabzug schreibt, mit einem Geheimnis.
	 */
	public function traceLinesWithSecrets(): array {
		$lines = [
			"OC\\User\\Manager->checkStoredPassword('alice', 'geheim')",
			"OC\\User\\Manager->createUser('alice', 'geheim')",
			"OC\\User\\Manager->createUserFromBackend('alice', 'geheim', Object(OC\\User\\Database))",
			"OC\\User\\Session->loginUser(Object(OC\\User\\User), 'geheim')",
			"OC\\User\\Session->loginWithToken('geheim')",
			"OC\\User\\Session->loginWithCookie('alice', 'geheim')",
			"OC\\User\\Session->updateSessionTokenPassword('geheim')",
			"OC\\Authentication\\Token\\DefaultTokenProvider->encryptPassword('geheim', 'geheim')",
			"OC\\Security\\Hasher->hash('geheim')",
			"OC\\Security\\Hasher->verify('geheim', '1|\$2y\$10...', '')",
			"OC\\Share20\\Manager->verifyPassword('geheim')",
			"OCA\\DAV\\Connector\\PublicAuth->checkSharePassword(Object(OC\\Share20\\Share), 'geheim')",
			"OCA\\Files_Sharing\\Controllers\\ShareController->authenticate('token', 'geheim')",
			"OCA\\Files_Sharing\\Helper::authenticate(Array, 'geheim')",
			"OC\\Share\\MailNotifications->sendLinkShareMail(Object(OC\\User\\User), Array, 'https://...', '', 'geheim')",
			"OC\\Core\\Controller\\LostController->resetform('geheim', 'alice')",
			"OC\\Core\\Controller\\OccController->execute('status', 'geheim')",
			"OC\\Settings\\Controller\\UsersController->create('alice', 'geheim', Array)",
			"OC\\Settings\\Controller\\MailSettingsController->storeCredentials('user', 'geheim')",
			"OCA\\Federation\\DbHandler->addSharedSecret('https://...', 'geheim')",
			"OCA\\Federation\\Controller\\OCSAuthAPIController->requestSharedSecret('https://...', 'geheim')",
			"OCA\\OcoMcp\\Tools\\UsersTool->create('alice', 'geheim')",
			"Icewind\\SMB\\BasicAuth->__construct('user', 'workgroup', 'geheim')",
			"OCA\\Files_Sharing\\External\\Manager->addShare('https://...', 'token', 'geheim', '/a', 'bob')",
		];
		return \array_combine($lines, \array_map(static function ($line) {
			return [$line];
		}, $lines));
	}

	/**
	 * @dataProvider traceLinesWithSecrets
	 */
	public function testSecretsInStackTracesAreReplaced(string $line): void {
		$trace = "#0 /srv/a.php(12): Foo->bar('lesbar')\n#1 /srv/b.php(34): $line\n#2 {main}";
		$replaced = Log::replaceSensitiveData($trace);

		$this->assertStringNotContainsString('geheim', $replaced);
		$this->assertStringContainsString('(*** sensitive parameters replaced ***)', $replaced);
		$this->assertStringContainsString("#0 /srv/a.php(12): Foo->bar('lesbar')\n", $replaced);
		$this->assertStringEndsWith("\n#2 {main}", $replaced);
	}

	/**
	 * Allgemeine Namen stehen nur mit ihrer Klasse in der Liste, damit andere
	 * Stapelabzuege lesbar bleiben.
	 */
	public function testCommonMethodNamesOfOtherClassesStayReadable(): void {
		$trace = "#0 a.php(1): OC\\Share20\\Manager->create('x')\n#1 b.php(2): Symfony\\Command->execute('y')\n#2 c.php(3): OC\\Files\\View->hash('md5', 'z')";
		$this->assertSame($trace, Log::replaceSensitiveData($trace));
	}

	/**
	 * Klassen, durch deren Methoden Kennwoerter und Token gehen.
	 */
	public function classesHandlingSecrets(): array {
		return [
			[\OC\User\Session::class],
			[\OC\User\Manager::class],
			[\OC\User\User::class],
			[\OC\User\Database::class],
			[\OC\User\TokenAuthModule::class],
			[\OC\Authentication\Token\DefaultTokenProvider::class],
			[\OC\Share20\Manager::class],
			[\OC\Share\MailNotifications::class],
			[\OC\Core\Controller\LoginController::class],
			[\OC\Core\Controller\LostController::class],
			[\OC\Core\Controller\OccController::class],
			[\OC\Core\Controller\OcsController::class],
			[\OC\Settings\Controller\UsersController::class],
			[\OC\Settings\Controller\MailSettingsController::class],
		];
	}

	/**
	 * Bekommt eine dieser Klassen eine neue Methode mit einem Kennwort oder
	 * Token, faellt sie hier auf, solange sie nicht in der Liste in OC\Log steht.
	 *
	 * @dataProvider classesHandlingSecrets
	 */
	public function testMethodsTakingSecretsAreOnTheList(string $class): void {
		// Token einer Freigabe: steht in jeder Adresse der Freigabe und im Zugriffsprotokoll
		$noSecret = ['OC\Share20\Manager->getShareByToken'];
		$missing = [];
		foreach ((new \ReflectionClass($class))->getMethods() as $method) {
			if ($method->getDeclaringClass()->getName() !== $class) {
				continue;
			}
			foreach ($method->getParameters() as $parameter) {
				$type = $parameter->getType();
				$isObject = $type instanceof \ReflectionNamedType && !$type->isBuiltin();
				$isSwitch = $type instanceof \ReflectionNamedType && $type->getName() === 'bool';
				if ($isObject || $isSwitch || \preg_match('/passw(or)?d$|secret$|token$/i', $parameter->getName()) !== 1) {
					continue;
				}
				$call = $class . ($method->isStatic() ? '::' : '->') . $method->getName();
				if (!\in_array($call, $noSecret, true) && Log::replaceSensitiveData("$call('x')") === "$call('x')") {
					$missing[] = "$call(\${$parameter->getName()})";
				}
			}
		}
		$this->assertSame([], $missing, 'add these methods to OC\Log::$methodsWithSensitiveParameters');
	}

	public function testPasswordInCallback(): void {
		$config = $this->createMock(IConfig::class);
		$logger = $this->createMock(ILogger::class);
		$accountMapper = $this->createMock(AccountMapper::class);
		$syncService = $this->createMock(SyncService::class);
		$userSearch = $this->createMock(UserSearch::class);

		$manager = new Manager(
			$config,
			$logger,
			$accountMapper,
			$syncService,
			$userSearch
		);
		$manager->listen('\OC\User', 'preLogin', function ($uid, $password) {
			$e = new \Exception('test');
			$this->logger->logException($e);
			$logLines = $this->getLogs();

			foreach ($logLines as $logLine) {
				$logLine = $logLine['message'];
				$this->assertStringNotContainsString($uid, $logLine);
				$this->assertStringNotContainsString($password, $logLine);
				$this->assertMatchesRegularExpression(
					'!{closure:.*?}\(\*\*\* sensitive parameters replaced \*\*\*\)!',
					$logLine
				);
			}
		});

		$login = 'user1';
		$password = '123456';
		$manager->emit('\OC\User', 'preLogin', [$login, $password]);
	}

	public function testExtraFields(): void {
		$extraFields = [
			'one' => 'un',
			'two' => 'deux',
			'three' => 'trois',
		];

		// with fields calls "writeExtra"
		$this->logger->info(
			'extra fields test',
			[
				'extraFields' => $extraFields
			]
		);

		// without fields calls "write"
		$this->logger->info('no fields');

		$logLines = $this->getLogs();

		$this->assertEquals([
			'app' => 'no app in context',
			'message' => 'extra fields test',
			'level' => 1,
			'logConditionFile' => null,
			'extraFields' => [
				'one' => 'un',
				'two' => 'deux',
				'three' => 'trois'
			]
		], $logLines[0]);
		$this->assertEquals([
			'app' => 'no app in context',
			'message' => 'no fields',
			'level' => 1,
			'logConditionFile' => null
		], $logLines[1]);
	}

	public function testEvents(): void {
		$this->config
			->method('getValue')
			->will(($this->returnValueMap([
				['loglevel', Util::WARN, Util::WARN],
			])));

		$beforeWriteEvent = null;
		$this->eventDispatcher->addListener(
			'log.beforewrite',
			function (GenericEvent $event) use (&$beforeWriteEvent) {
				$beforeWriteEvent = $event;
			}
		);
		$afterWriteEvent = null;
		$this->eventDispatcher->addListener(
			'log.afterwrite',
			function (GenericEvent $event) use (&$afterWriteEvent) {
				$afterWriteEvent = $event;
			}
		);

		$this->logger->debug(
			'some {test} message',
			[
				'app' => 'testapp',
				'test' => 'replaced',
				'extraFields' => ['extra' => 'one'],
			]
		);

		$this->assertNotNull($beforeWriteEvent, 'before event was triggered');
		$this->assertNotNull($afterWriteEvent, 'before event was triggered');

		$expectedArgs = [
			'app' => 'testapp',
			'loglevel' => Util::DEBUG,
			'message' => 'some {test} message',
			'formattedMessage' => 'some replaced message',
			'context' => [
				'app' => 'testapp',
				'test' => 'replaced',
			],
			'extraFields' => ['extra' => 'one'],
			'exception' => null
		];

		$this->assertEquals($expectedArgs, $beforeWriteEvent->getArguments(), 'before event arguments match');
		$this->assertEquals($expectedArgs, $afterWriteEvent->getArguments(), 'after event arguments match');
	}

	public function testOriginalExceptionIsProvidedAsExtraField(): void {
		$e = new \Exception('test');

		$beforeWriteEvent = null;
		$this->eventDispatcher->addListener(
			'log.beforewrite',
			function (GenericEvent $event) use (&$beforeWriteEvent) {
				$beforeWriteEvent = $event;
			}
		);
		$this->logger->logException($e);
		$eventArguments = $beforeWriteEvent->getArguments();
		$this->assertArrayHasKey('exception', $eventArguments, 'exception field is set');
		$this->assertSame($e, $eventArguments['exception'], 'the original exception is passed');
	}
}
