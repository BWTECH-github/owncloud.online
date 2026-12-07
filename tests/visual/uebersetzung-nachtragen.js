/**
 * Traegt einen neuen Textbaustein in alle vorhandenen Sprachdateien einer App ein.
 *
 * Aufruf: node uebersetzung-nachtragen.js
 *
 * Die Dateien behalten ihre Reihenfolge (Transifex-Reihenfolge, nicht alphabetisch),
 * darum wird rein textuell vor der schliessenden Klammer angehaengt.
 * Sprachen ohne Eintrag in der Tabelle werden gemeldet, nicht stillschweigend
 * uebersprungen.
 */
const fs = require('fs');
const pfad = require('path');

const WURZEL = pfad.join(__dirname, '..', '..');
const APP = 'settings';
const ORDNER = pfad.join(WURZEL, APP, 'l10n');

const SCHLUESSEL = 'Rating: {score}/5';

// Nur das Wort vor dem Doppelpunkt unterscheidet sich; "{score}/5" bleibt
// in jeder Sprache gleich und kann so nicht kaputtgehen.
const WORT = {
	af_ZA: 'Gradering', ar: 'التقييم', ast: 'Valoración', az: 'Reytinq',
	be: 'Ацэнка', bg_BG: 'Оценка', bn_BD: 'রেটিং', bn_IN: 'রেটিং',
	bs: 'Ocjena', ca: 'Valoració', cs: 'Hodnocení', cs_CZ: 'Hodnocení',
	cy_GB: 'Sgôr', da: 'Bedømmelse', de: 'Bewertung', de_AT: 'Bewertung',
	de_CH: 'Bewertung', de_DE: 'Bewertung', el: 'Βαθμολογία',
	en_GB: 'Rating', en_US: 'Rating', eo: 'Takso', es: 'Valoración',
	es_419: 'Valoración', es_AR: 'Valoración', es_CL: 'Valoración',
	es_ES: 'Valoración', es_MX: 'Valoración', et_EE: 'Hinnang',
	eu: 'Balorazioa', fa: 'امتیاز', fi_FI: 'Arvio', fil: 'Rating',
	fr: 'Note', gl: 'Valoración', gu: 'રેટિંગ', he: 'דירוג', hi: 'रेटिंग',
	hr: 'Ocjena', hu_HU: 'Értékelés', hy: 'Գնահատական', ia: 'Valutation',
	id: 'Peringkat', id_ID: 'Peringkat', is: 'Einkunn', it: 'Valutazione',
	ja: '評価', jv: 'Rating', ka_GE: 'შეფასება', km: 'ការវាយតម្លៃ',
	kn: 'ರೇಟಿಂಗ್', ko: '평점', ku_IQ: 'Nirx', lb: 'Bewäertung',
	lo: 'ການຈັດອັນດັບ', lt_LT: 'Įvertinimas', lv: 'Vērtējums', mk: 'Оценка',
	mn: 'Үнэлгээ', mr: 'रेटिंग', ms_MY: 'Penilaian',
	my_MM: 'အဆင့်သတ်မှတ်ချက်', nb_NO: 'Vurdering', nds: 'Bewertung',
	nl: 'Beoordeling', nn_NO: 'Vurdering', oc: 'Nòta', pa: 'ਰੇਟਿੰਗ',
	pl: 'Ocena', pl_PL: 'Ocena', pt_BR: 'Avaliação', pt_PT: 'Avaliação',
	ro: 'Evaluare', ru: 'Оценка', ru_RU: 'Оценка', si: 'ශ්‍රේණිගත කිරීම',
	si_LK: 'ශ්‍රේණිගත කිරීම', sk: 'Hodnotenie', sk_SK: 'Hodnotenie',
	sl: 'Ocena', sq: 'Vlerësimi', sr: 'Оцена', 'sr@latin': 'Ocena',
	sv: 'Betyg', sv_SE: 'Betyg', ta: 'மதிப்பீடு', ta_IN: 'மதிப்பீடு',
	ta_LK: 'மதிப்பீடு', te: 'రేటింగ్', tg_TJ: 'Баҳо', th_TH: 'คะแนน',
	tr: 'Değerlendirme', tr_TR: 'Değerlendirme', ug: 'باھالاش',
	uk: 'Оцінка', ur_PK: 'درجہ بندی', uz: 'Reyting', vi: 'Đánh giá',
	'zh-Hans': '评分', 'zh_CN.GB2312': '评分', zh_CN: '评分',
	zh_HK: '評分', zh_TW: '評分'
};

/**
 * Haengt eine Zeile ans Ende des Uebersetzungsblocks an -- nicht ans Dateiende.
 * Der Block endet vor "},\"pluralForm\"" (JSON) bzw. vor "},\n\"nplurals" (JS).
 */
function anhaengen(roh, zeile) {
	const treffer = /\n\}\s*,\s*(?:"pluralForm"|"nplurals)/.exec(roh);
	if (!treffer) { return null; }
	const stelle = treffer.index;
	return roh.slice(0, stelle) + ',\n' + zeile + roh.slice(stelle);
}

let geschrieben = 0;
const fehlend = [];
const kaputt = [];

for (const datei of fs.readdirSync(ORDNER).filter((n) => n.endsWith('.json'))) {
	const sprache = datei.replace(/\.json$/, '');
	const wort = WORT[sprache];
	if (!wort) { fehlend.push(sprache); continue; }

	const wert = wort + ': {score}/5';
	const zeile = '    ' + JSON.stringify(SCHLUESSEL) + ' : ' + JSON.stringify(wert);

	for (const name of [datei, sprache + '.js']) {
		const p = pfad.join(ORDNER, name);
		if (!fs.existsSync(p)) { continue; }
		const roh = fs.readFileSync(p, 'utf8');
		if (roh.indexOf(JSON.stringify(SCHLUESSEL)) >= 0) { continue; }
		const neu = anhaengen(roh, zeile);
		if (neu === null) { kaputt.push(name); continue; }
		fs.writeFileSync(p, neu, 'utf8');
	}

	// Gegenprobe: die JSON muss weiterhin gueltig sein und den Platzhalter tragen
	const geprueft = JSON.parse(fs.readFileSync(pfad.join(ORDNER, datei), 'utf8'));
	if (!/\{score\}/.test(geprueft.translations[SCHLUESSEL] || '')) {
		kaputt.push(datei + ' (Platzhalter fehlt)');
		continue;
	}
	geschrieben++;
}

console.log(geschrieben + ' Sprachen ergaenzt.');
if (fehlend.length) { console.log('OHNE UEBERSETZUNG: ' + fehlend.join(', ')); }
if (kaputt.length) { console.log('FEHLERHAFT: ' + kaputt.join(', ')); }
if (fehlend.length || kaputt.length) { process.exitCode = 1; }
