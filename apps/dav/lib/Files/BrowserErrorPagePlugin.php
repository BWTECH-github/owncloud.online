<?php
/**
 * @author Lukas Reschke <lukas@statuscode.ch>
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
 */

namespace OCA\DAV\Files;

use OC\AppFramework\Http\Request;
use OC_Template;
use OCP\IRequest;
use Sabre\DAV\Exception;
use Sabre\DAV\Server;
use Sabre\DAV\ServerPlugin;

class BrowserErrorPagePlugin extends ServerPlugin {
	/** @var Server */
	private $server;

	/**
	 * This initializes the plugin.
	 *
	 * This function is called by Sabre\DAV\Server, after
	 * addPlugin is called.
	 *
	 * This method should set up the required event subscriptions.
	 *
	 * @param Server $server
	 * @return void
	 */
	public function initialize(Server $server) {
		$this->server = $server;
		$server->on('exception', [$this, 'logException'], 1000);
	}

	/**
	 * @param IRequest $request
	 * @return bool
	 */
	public static function isBrowserRequest(IRequest $request) {
		if ($request->getMethod() !== 'GET') {
			return false;
		}
		// Seitenaufruf eines Browsers: Er verlangt ausdrücklich HTML und XHTML.
		// Die Liste der Kennungen unten erkennt das aktuelle Edge („Edg/“),
		// Opera („OPR/“) oder Samsung Internet nicht, weil hinter „Safari/…“
		// noch ein Zusatz steht - diese Browser bekamen rohes Sabre-XML.
		// application/xhtml+xml grenzt gegen Programmbibliotheken ab, deren
		// Vorgabe zwar text/html, aber kein XHTML nennt (Java:
		// „text/html, image/gif, image/jpeg, *; q=.2, */*; q=.2“); Sync-Clients
		// erhalten so weiter die XML-Fehlerantwort.
		$accept = (string)$request->getHeader('Accept');
		if (\stripos($accept, 'text/html') !== false && \stripos($accept, 'application/xhtml+xml') !== false) {
			return true;
		}
		return $request->isUserAgent([
			Request::USER_AGENT_IE,
			Request::USER_AGENT_MS_EDGE,
			Request::USER_AGENT_CHROME,
			Request::USER_AGENT_FIREFOX,
			Request::USER_AGENT_SAFARI,
		]);
	}

	/**
	 * @param \Throwable $ex
	 */
	public function logException(\Throwable $ex) {
		if ($ex instanceof Exception) {
			$httpCode = $ex->getHTTPCode();
			$headers = $ex->getHTTPHeaders($this->server);
		} else {
			$httpCode = 500;
			$headers = [];
		}
		$this->server->httpResponse->addHeaders($headers);
		$this->server->httpResponse->setStatus($httpCode);
		$body = $this->generateBody($ex);
		$this->server->httpResponse->setBody($body);
		// script-src wie auf allen übrigen Seiten (ContentSecurityPolicy:
		// evalScriptAllowed): Die Gastseite lädt die Kernskripte, und die bauen
		// Pluralformen (OC.L10N) und Vorlagen mit new Function. Ohne
		// 'unsafe-eval' warf die Fehlerseite Seitenfehler. Eingebettete
		// Skripte bleiben verboten.
		$this->server->httpResponse->setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-eval'; img-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self';");
		$this->sendResponse();
	}

	/**
	 * Überschrift der Fehlerseite in der Sprache der Person. getStatusText()
	 * liefert die englische Statuszeile („Forbidden“) auch auf einer deutschen
	 * Seite. Die Texte stammen aus dem Kernkatalog und liegen damit in allen
	 * Sprachen vor; seltene Codes zeigen das allgemeine „Fehler“, die Meldung
	 * darunter nennt den Grund.
	 *
	 * @param int $status
	 * @return string
	 */
	private function getTitle($status) {
		$l = \OC::$server->getL10N('core');
		switch ((int)$status) {
			case 403:
				return $l->t('Access forbidden');
			case 404:
				return $l->t('File not found');
			case 500:
				return $l->t('Internal Server Error');
			default:
				return $l->t('Error');
		}
	}

	/**
	 * Erklärung für die häufigen Fehler ohne eigene Überschrift, aus den
	 * vorhandenen Katalogen. null: keine, dann steht die Meldung selbst da.
	 *
	 * @param int $status
	 * @return string|null
	 */
	private function getHint($status) {
		switch ((int)$status) {
			case 423:
				$name = \basename((string)$this->server->httpRequest->getPath());
				if ($name === '') {
					return null;
				}
				// Der Text stammt aus der Dateien-App, dort mit Platzhalter in
				// geschweiften Klammern (JavaScript-Stil).
				return \str_replace(
					'{file}',
					$name,
					(string)\OC::$server->getL10N('files')->t('The file {file} is currently locked, please try again later')
				);
			case 503:
				return (string)\OC::$server->getL10N('lib')->t('Storage is temporarily not available');
			case 507:
				return (string)\OC::$server->getL10N('files')->t('Your storage is full, files can not be updated or synced anymore!');
			default:
				return null;
		}
	}

	/**
	 * @codeCoverageIgnore
	 * @param \Throwable $ex
	 * @return bool|string
	 */
	public function generateBody(\Throwable $ex) {
		$request = \OC::$server->getRequest();
		$status = $this->server->httpResponse->getStatus();
		$content = new OC_Template('dav', 'exception', 'guest');
		$content->assign('title', $this->getTitle($status));
		// Die Meldungen der DAV-Ausnahmen sind englisch (Sabre und die
		// DAV-Schicht übersetzen sie nicht). Für die häufigen Fälle steht ein
		// Satz aus den Katalogen darüber, die Meldung selbst wandert zu den
		// technischen Details. Wo sie bleibt, trägt sie lang="en", damit die
		// Sprachausgabe sie nicht deutsch vorliest (WCAG 3.1.2).
		$hinweis = $this->getHint($status);
		if ($hinweis !== null) {
			$content->assign('hint', $hinweis);
			$content->assign('detail', $ex->getMessage());
		} else {
			$content->assign('hint', $ex->getMessage());
			$content->assign('hintLang', 'en');
		}
		$content->assign('remoteAddr', $request->getRemoteAddress());
		$content->assign('requestID', $request->getId());
		return $content->fetchPage();
	}

	/**
	 * @codeCoverageIgnore
	 */
	public function sendResponse() {
		$this->server->sapi->sendResponse($this->server->httpResponse);
		exit();
	}
}
