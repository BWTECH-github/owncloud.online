<?php
/**
 * @author BW-Tech GmbH
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

namespace OC\App;

use OC\L10N\Factory;
use OCP\ILogger;

/**
 * Name, Kurz- und Langbeschreibung der Apps in der Sprache des Kontos
 * (Verwaltung → Apps).
 *
 * Die info.xml liefert diese Texte nur auf Englisch: Keine ausgelieferte App
 * trägt Übersetzungen mit lang-Attribut. Damit die Plugins dafür keine neue
 * Version brauchen, liegen die Übersetzungen hier im Kern, je Sprache eine
 * Datei resources/app-texts/<sprache>.json, Einträge nach App-ID. Gesucht wird
 * je Feld in der Sprache des Kontos, dann in ihrer Basissprache (de_AT → de),
 * dann in en; fehlt ein Feld überall, bleibt der Text aus der info.xml. Bringt
 * die info.xml selbst eine Fassung für die Sprache mit (<summary lang="de">),
 * geht sie dem Katalog vor. Der en-Katalog ersetzt die info.xml nur dort, wo
 * ihr Text so nicht in die Oberfläche gehört (fremder Produktname,
 * zweisprachige Beschreibung) oder eine Kurzbeschreibung fehlt.
 *
 * Die Autorzeile übersetzt der Katalog nach Muster: „<Autoren>, modified by
 * <Bearbeiter>“ wird zu z. B. „<Autoren>, angepasst von <Bearbeiter>“, und die
 * Firmen- und Projektnamen des Ursprungsprojekts erscheinen neutral als
 * „ursprüngliche Autoren“. Die Urheberangaben im Code, in der info.xml und in
 * den Lizenzdateien bleiben, wie sie sind.
 *
 * Lizenzkürzel der info.xml (apl2, GPLv2, AGPL-3.0-only) erscheinen mit ihrem
 * üblichen Namen aus "licenses" (Schlüssel klein geschrieben); unbekannte
 * bleiben, wie sie sind. en schreibt „Apache 2.0“, de koppelt durch, weil der
 * Name vor „-lizenziert“ steht: „Apache-2.0-lizenziert“.
 *
 * Aufbau einer Katalogdatei (geprüft von build/pruefe-app-texte.js):
 *   {
 *     "language": "de",
 *     "machineTranslated": false,   (true: maschinell übersetzt, Prüfung durch Muttersprachler offen)
 *     "author": {"originalAuthors": "…", "modifiedBy": "%1$s, angepasst von %2$s",
 *                "basedOn": "%1$s auf Grundlage der Arbeit von %2$s"},
 *     "licenses": {"apl2": "Apache-2.0", …},   (optional)
 *     "apps": {"<App-ID>": {"name": "…", "summary": "…", "description": "…"}}
 *   }
 * Beschreibungen sind Markdown wie in der info.xml; Absätze trennt eine Leerzeile.
 */
class AppTextCatalog {
	/** Die übersetzbaren Felder der info.xml */
	public const FIELDS = ['name', 'summary', 'description'];

	/** Trenner, den die info.xml der angepassten Apps zwischen Ursprung und Bearbeiter setzt */
	private const MODIFIED_BY = ', modified by ';

	/** „<Firma> based on work of <Namen>“ (richdocuments) */
	private const BASED_ON = ' based on work of ';

	/** Autorangaben des Ursprungsprojekts, die neutral erscheinen */
	private const UPSTREAM_AUTHOR = '/^ownCloud(?:\s+(?:GmbH|contributors))?$/i';

	/** @var string */
	private $directory;

	/** @var ILogger|null */
	private $logger;

	/** @var array<string, array> geladene Kataloge je Sprache, leer bei fehlender oder kaputter Datei */
	private $catalogs = [];

	public function __construct(?string $directory = null, ?ILogger $logger = null) {
		$this->directory = $directory ?? \OC::$SERVERROOT . '/resources/app-texts';
		$this->logger = $logger;
	}

	/**
	 * Sprachen in Suchreihenfolge: die Sprache selbst, ihre Basissprache, en.
	 *
	 * @return string[]
	 */
	public function languageChain(string $language): array {
		$chain = [];
		foreach ([$language, Factory::getBaseLanguage($language)] as $candidate) {
			// Die Sprache wird Teil eines Dateinamens: nur Kennungen wie de_DE, sr@latin oder zh-Hans.
			if (\is_string($candidate) && \preg_match('/^[A-Za-z0-9_@-]+$/', $candidate) === 1) {
				$chain[] = $candidate;
			}
		}
		$chain[] = 'en';
		return \array_values(\array_unique($chain));
	}

	/**
	 * Gibt die App-Info mit den Texten der Sprache zurück.
	 *
	 * Unter textLanguages steht je Feld die Sprache des gewählten Textes - die
	 * Oberfläche zeichnet damit fremdsprachige Blöcke mit lang aus (WCAG
	 * 3.1.2). Texte der info.xml ohne lang-Attribut fehlen dort.
	 */
	public function localize(array $info, string $language): array {
		$appId = $info['id'] ?? null;
		if (!\is_string($appId) || $appId === '') {
			return $info;
		}
		$chain = $this->languageChain($language);

		$languages = [];
		foreach (self::FIELDS as $field) {
			$current = $info[$field] ?? null;
			[$text, $lang] = $this->pick($appId, $field, $this->variants($current), $chain);
			// Der Text der info.xml ohne Sprachangabe bleibt, wie er ist.
			if ($text === null || ($lang === null && \is_string($current))) {
				continue;
			}
			$info[$field] = $field === 'description' ? $this->normalizeDescription($text) : \trim($text);
			if ($lang !== null) {
				$languages[$field] = $lang;
			}
		}
		if ($languages !== []) {
			$info['textLanguages'] = $languages;
		}

		if (isset($info['author'])) {
			$info['author'] = $this->localizeAuthor($info['author'], $chain);
		}
		// Die info.xml schreibt <licence> oder <license>
		foreach (['licence', 'license'] as $key) {
			if (isset($info[$key]) && \is_string($info[$key])) {
				$info[$key] = $this->licenseName($info[$key], $chain);
			}
		}
		return $info;
	}

	/**
	 * Üblicher Name eines Lizenzkürzels (apl2 → Apache 2.0); unbekannte Kürzel bleiben.
	 *
	 * @param string[] $chain
	 */
	private function licenseName(string $code, array $chain): string {
		$key = \strtolower(\trim($code));
		foreach ($chain as $lang) {
			$name = $this->catalog($lang)['licenses'][$key] ?? null;
			if (\is_string($name) && $name !== '') {
				return $name;
			}
		}
		return $code;
	}

	/**
	 * Fassungen eines Feldes der info.xml nach Sprache. InfoParser liefert
	 * <summary lang="de">…</summary> als {@attributes: {lang}, @value} und
	 * mehrere Fassungen als Liste; Schlüssel '' = ohne lang-Attribut.
	 *
	 * @param mixed $value
	 * @return array<string, string>
	 */
	private function variants($value): array {
		if (\is_string($value)) {
			return ['' => $value];
		}
		if (!\is_array($value)) {
			return [];
		}
		$variants = [];
		foreach (isset($value['@value']) ? [$value] : $value as $entry) {
			if (\is_string($entry)) {
				$variants[''] ??= $entry;
			} elseif (\is_array($entry) && \is_string($entry['@value'] ?? null)) {
				$variants[(string)($entry['@attributes']['lang'] ?? '')] ??= $entry['@value'];
			}
		}
		return $variants;
	}

	/**
	 * Text eines Feldes für die Sprachkette und seine Sprache (null: Text der
	 * info.xml ohne lang-Attribut).
	 *
	 * @param array<string, string> $variants
	 * @param string[] $chain
	 * @return array{0: ?string, 1: ?string}
	 */
	private function pick(string $appId, string $field, array $variants, array $chain): array {
		foreach ($chain as $lang) {
			$catalogText = $this->catalog($lang)['apps'][$appId][$field] ?? null;
			// Eine Übersetzung in der info.xml geht dem Katalog vor. Bei en zuerst
			// der Katalog: er ersetzt englische Texte, die so nicht in die Oberfläche gehören.
			$candidates = $lang === 'en'
				? [$catalogText, $variants['en'] ?? null]
				: [$variants[$lang] ?? null, $catalogText];
			foreach ($candidates as $text) {
				if (\is_string($text) && \trim($text) !== '') {
					return [$text, $lang];
				}
			}
		}
		foreach (\array_unique(['', ...\array_keys($variants)]) as $lang) {
			if (isset($variants[$lang])) {
				return [$variants[$lang], $lang === '' ? null : (string)$lang];
			}
		}
		return [null, null];
	}

	/**
	 * Autorangabe in der Form, wie InfoParser sie liefert: Text, {@value, @attributes}
	 * oder eine Liste davon (mehrere <author>).
	 *
	 * @param mixed $author
	 * @param string[] $chain
	 * @return mixed
	 */
	private function localizeAuthor($author, array $chain) {
		if (\is_string($author)) {
			return $this->localizeAuthorText($author, $chain);
		}
		if (!\is_array($author)) {
			return $author;
		}
		if (isset($author['@value'])) {
			if (\is_string($author['@value'])) {
				$author['@value'] = $this->localizeAuthorText($author['@value'], $chain);
			}
			return $author;
		}
		foreach ($author as $key => $entry) {
			if (\is_int($key)) {
				$author[$key] = $this->localizeAuthor($entry, $chain);
			}
		}
		return $author;
	}

	/**
	 * @param string[] $chain
	 */
	private function localizeAuthorText(string $author, array $chain): string {
		$original = $author;
		$modifier = null;
		$position = \strrpos($author, self::MODIFIED_BY);
		if ($position !== false) {
			$original = \substr($author, 0, $position);
			$modifier = \substr($author, $position + \strlen(self::MODIFIED_BY));
		}
		$original = $this->localizeOriginalAuthors($original, $chain);
		if ($modifier === null) {
			return $original;
		}
		$pattern = $this->phrase($chain, 'modifiedBy') ?? '%1$s, modified by %2$s';
		return \strtr($pattern, ['%1$s' => $original, '%2$s' => $modifier]);
	}

	/**
	 * Der Teil der Autorangabe vor „, modified by“.
	 *
	 * @param string[] $chain
	 */
	private function localizeOriginalAuthors(string $authors, array $chain): string {
		if (\preg_match(self::UPSTREAM_AUTHOR, \trim($authors)) === 1) {
			return $this->phrase($chain, 'originalAuthors') ?? 'the original authors';
		}
		// Namenslisten ohne englisches „and“, in jeder Sprache lesbar: „A, B and C“ → „A, B, C“
		$authors = \str_replace(' and ', ', ', $authors);
		$position = \strpos($authors, self::BASED_ON);
		if ($position === false) {
			return $authors;
		}
		$pattern = $this->phrase($chain, 'basedOn') ?? '%1$s based on work of %2$s';
		return \strtr($pattern, [
			'%1$s' => \substr($authors, 0, $position),
			'%2$s' => \substr($authors, $position + \strlen(self::BASED_ON)),
		]);
	}

	/**
	 * @param string[] $chain
	 */
	private function phrase(array $chain, string $key): ?string {
		foreach ($chain as $lang) {
			$text = $this->catalog($lang)['author'][$key] ?? null;
			if (\is_string($text) && $text !== '') {
				return $text;
			}
		}
		return null;
	}

	/**
	 * Absätze wie bei der info.xml (OC_App::parseAppInfo): Umbrüche innerhalb
	 * eines Absatzes werden zu Leerzeichen, Absätze trennt eine Leerzeile.
	 */
	private function normalizeDescription(string $text): string {
		return \OC_App::parseAppInfo(['description' => $text])['description'];
	}

	private function catalog(string $language): array {
		if (isset($this->catalogs[$language])) {
			return $this->catalogs[$language];
		}
		$catalog = [];
		$file = $this->directory . '/' . $language . '.json';
		if (\is_file($file)) {
			try {
				$data = \json_decode((string)\file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
				if (\is_array($data)) {
					$catalog = $data;
				}
			} catch (\JsonException $e) {
				// Eine kaputte Datei darf die Seite nicht kosten: die Texte der info.xml bleiben stehen.
				$this->logger()->warning('App text catalog {file} is not valid JSON: {message}', [
					'app' => 'core',
					'file' => $file,
					'message' => $e->getMessage(),
				]);
			}
		}
		return $this->catalogs[$language] = $catalog;
	}

	private function logger(): ILogger {
		if ($this->logger === null) {
			$this->logger = \OC::$server->getLogger();
		}
		return $this->logger;
	}
}
