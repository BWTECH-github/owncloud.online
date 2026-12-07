<?php
/**
 * @author Thomas Müller <thomas.mueller@tmit.eu>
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
 * Modified by BW-Tech GmbH on 2026-03-16.
 * Changes:
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - php8.3 (#41449)
 */
namespace OCA\DAV\CalDAV\Schedule;

use OCP\ILogger;
use OCP\IRequest;
use OCP\Mail\IMailer;
use Sabre\CalDAV\Schedule\IMipPlugin as SabreIMipPlugin;
use Sabre\VObject\ITip;

/**
 * iMIP handler.
 *
 * This class is responsible for sending out iMIP messages. iMIP is the
 * email-based transport for iTIP. iTIP deals with scheduling operations for
 * iCalendar objects.
 *
 * If you want to customize the email that gets sent out, you can do so by
 * extending this class and overriding the sendMessage method.
 *
 * @copyright Copyright (C) 2007-2015 fruux GmbH (https://fruux.com/).
 * @author Evert Pot (http://evertpot.com/)
 * @license http://sabre.io/license/ Modified BSD License
 */
class IMipPlugin extends SabreIMipPlugin {
	/** @var IMailer */
	private $mailer;

	/** @var ILogger */
	private $logger;

	/** @var IRequest */
	private $request;

	/**
	 * Creates the email handler.
	 *
	 * @param IMailer $mailer
	 * @param ILogger $logger
	 * @param IRequest $request
	 */
	public function __construct(IMailer $mailer, ILogger $logger, IRequest $request) {
		parent::__construct('');
		$this->mailer = $mailer;
		$this->logger = $logger;
		$this->request = $request;
	}

	/**
	 * Event handler for the 'schedule' event.
	 *
	 * @param ITip\Message $iTipMessage
	 * @return void
	 */
	public function schedule(ITip\Message $iTipMessage) {
		// Not sending any emails if OC-CalDav-Import header is set
		if ($this->request->getHeader('OC-CalDav-Import') !== null) {
			return;
		}

		// Not sending any emails if the system considers the update
		// insignificant.
		if (!$iTipMessage->significantChange) {
			if (!$iTipMessage->scheduleStatus) {
				$iTipMessage->scheduleStatus = '1.0;We got the message, but it\'s not significant enough to warrant an email';
			}
			return;
		}

		$summary = $iTipMessage->message->VEVENT->SUMMARY;

		if (\parse_url($iTipMessage->sender, PHP_URL_SCHEME) !== 'mailto') {
			return;
		}

		if (\parse_url($iTipMessage->recipient, PHP_URL_SCHEME) !== 'mailto') {
			return;
		}

		$sender = \substr($iTipMessage->sender, 7);
		$recipient = \substr($iTipMessage->recipient, 7);

		$senderName = $iTipMessage->senderName ?: null;
		$recipientName = $iTipMessage->recipientName ?: null;

		$l10n = \OC::$server->getL10N('dav');
		$subject = 'SabreDAV iTIP message';
		switch (\strtoupper($iTipMessage->method)) {
			case 'REPLY':
				$subject = 'Re: ' . $summary;
				break;
			case 'REQUEST':
				$subject = (string)$l10n->t('Invitation: %s', [$summary]);
				break;
			case 'CANCEL':
				$subject = (string)$l10n->t('Cancelled: %s', [$summary]);
				$iTipMessage->message->VEVENT->STATUS = 'CANCELLED';
				break;
		}

		$contentType = 'text/calendar; charset=UTF-8; method=' . $iTipMessage->method;

		try {
			// Inside the try: the mail layer rejects an address it cannot use
			// (e.g. the organizer's) with an exception, which must not abort
			// saving the event either.
			$message = $this->mailer->createMessage();
			try {
				// An attendee address no mail can go to ('MAILTO:hausmeister')
				// must only cost this invitation, not the whole PUT of the
				// event. setTo() applies the very check the mail layer uses
				// when sending, so no address it accepts is left out here.
				$message->setTo([$recipient => $recipientName]);
			} catch (\InvalidArgumentException $ex) {
				// Symfony's RfcComplianceException (and its rejection of
				// control characters) both extend \InvalidArgumentException.
				$this->logger->warning('Not sending an invitation to the invalid attendee address {recipient}', ['app' => 'dav', 'recipient' => $recipient]);
				$iTipMessage->scheduleStatus = '3.7;Invalid calendar user address';
				return;
			}
			// Versand mit der Adresse des Organisators scheitert bei fremden Domänen an
			// SPF/DMARC: Absender ist noreply der Instanz, Antworten gehen an den Organisator.
			$instanz = (new \OCP\Defaults())->getName();
			$fromName = $senderName === null
				? $instanz
				: (string)\OC::$server->getL10N('lib')->t('%s via %s', [$senderName, $instanz]);
			$message->setReplyTo([$sender => $senderName])
				->setFrom([\OCP\Util::getDefaultEmailAddress('noreply') => $fromName])
				->setSubject($subject)
				->setBody($iTipMessage->message->serialize(), $contentType);

			$failed = $this->mailer->send($message);
			$iTipMessage->scheduleStatus = '1.1; Scheduling message is sent via iMip';
			if ($failed) {
				$this->logger->error('Unable to deliver message to {failed}', ['app' => 'dav', 'failed' =>  \implode(', ', $failed)]);
				$iTipMessage->scheduleStatus = '5.0; EMail delivery failed';
			}
		} catch (\Exception $ex) {
			$this->logger->logException($ex, ['app' => 'dav']);
			$iTipMessage->scheduleStatus = '5.0; EMail delivery failed';
		}
	}
}
