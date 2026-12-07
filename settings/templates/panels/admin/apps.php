<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-11-26.
 * Changes:
 *   - map the remaining doc keys, drop the hardcoded upstream manual link
 *   - show the app summary in the row
 */
vendor_script('core', 'handlebars/handlebars');
vendor_script('core', 'markdown-it/dist/browser/markdown-it.umd.min');
script('settings', 'admin-apps');
script('settings', 'panels/apps-liste');
/**
 * @var array $_
 * @var \OCP\IL10N $l
 * @var OC_Defaults $theme
 */
?>
<div class="section">
	<h2 class="app-name"><?php p($l->t('Apps Management'));?></h2>

	<script id="app-template" type="text/x-handlebars">
		<div class="section oco-app-zeile" id="app-{{id}}" data-app-name="{{name}}" data-active="{{active}}"{{#unless canDisable}} data-kern="1"{{/unless}}>
		<div class="oco-app-kopf">
		{{#if preview}}
		<div class="app-image{{#if previewAsIcon}} app-image-icon{{/if}} hidden">
		</div>
		{{/if}}
		<span class="oco-app-kachel" aria-hidden="true"></span>

		<div class="oco-app-mitte">
			<h2 class="app-name">
				{{#if detailpage}}
					<a href="{{detailpage}}" target="_blank" rel="noreferrer">{{name}}</a>
				{{else}}
					{{name}}
				{{/if}}
			</h2>
			<div class="oco-app-kurz">{{summary}}</div>
		</div>

		<div class="oco-app-meta">
			<div class="app-version"> {{version}}</div>
			{{#if profilepage}}<a href="{{profilepage}}" target="_blank" rel="noreferrer">{{/if}}
			<div class="app-author"><?php p($l->t('by %s', ['{{author}}']));?>
				{{#if licence}}
				(<?php p($l->t('%s-licensed', ['{{licence}}'])); ?>)
				{{/if}}
			</div>
			{{#if profilepage}}</a>{{/if}}
		</div>

		<div class="app-level oco-app-stufe">
			{{{level}}}
		</div>
		{{#if score}}
		<div class="app-score">{{{score}}}</div>
		{{/if}}
		<div class="app-detailpage"></div>

		<?php /* Der Zustand steht doppelt: als Wort im Chip und als Stellung
				 des Schalters. Farbe allein traegt hier keine Aussage
				 (WCAG 1.4.1). */ ?>
		<span class="oco-chip oco-app-status {{#if active}}oco-chip--an{{else}}oco-chip--aus{{/if}}">
			{{#if active}}<?php p($l->t('Enabled')); ?>{{else}}<?php p($l->t('Disabled')); ?>{{/if}}
		</span>

		<?php /* Kern-Apps (canDisable = false) haben keinen Abschaltknopf; der
				 Chip nennt den Zustand. Einschalten geht immer. */ ?>
		<div class="oco-app-schalter">
		{{#if active}}
			{{#if canDisable}}
			<input class="enable oco-app-knopf oco-app-knopf--an" type="submit" data-appid="{{id}}" data-active="true" value="<?php p($l->t("Disable"));?>"/>
			{{/if}}
		{{else}}
			<input class="enable oco-app-knopf{{#if needsDownload}} needs-download{{/if}}" type="submit" data-appid="{{id}}" data-active="false" {{#unless canInstall}}disabled="disabled"{{/unless}} value="<?php p($l->t("Enable"));?>"/>
		{{/if}}
		</div>
		</div><!-- oco-app-kopf -->

		<div class="app-description-container hidden">
			<div class="app-description"><pre>{{md description}}</pre></div>
			<!--<div class="app-changed">{{changed}}</div>-->
			{{#if documentation}}
			<p class="documentation">
				<?php p($l->t("Documentation:"));?>
				{{#if documentation.user}}
				<span class="userDocumentation">
				<a class="appslink" href="{{documentation.user}}" target="_blank" rel="noreferrer"><?php p($l->t('User documentation'));?> ↗</a>
				</span>
				{{/if}}

				{{#if documentation.admin}}
				<span class="adminDocumentation">
				<a class="appslink" href="{{documentation.admin}}" target="_blank" rel="noreferrer"><?php p($l->t('Admin documentation'));?> ↗</a>
				</span>
				{{/if}}

				{{#if documentation.developer}}
				<span class="developerDocumentation">
				<a class="appslink" href="{{documentation.developer}}" target="_blank" rel="noreferrer"><?php p($l->t('Developer documentation'));?> ↗</a>
				</span>
				{{/if}}
			</p>
			{{/if}}

			{{#if website}}
			<a class="appslink" href="{{website}}" target="_blank" rel="noreferrer"><?php p($l->t('Visit website'));?> ↗</a>
			{{/if}}

			{{#if bugs}}
			<a class="appslink" href="{{bugs}}" target="_blank" rel="noreferrer"><?php p($l->t('Report a bug'));?> ↗</a>
			{{/if}}
		</div><!-- end app-description-container -->
		<?php /* Die beiden Umschalter waren <div role="link"> ohne tabindex: mit der
		   Tastatur ueberhaupt nicht erreichbar (200 Tabulatoren gemessen, kein
		   Treffer) - WCAG 2.1.1. Sie oeffnen und schliessen einen Bereich, sind
		   also Schalter, keine Verweise (WCAG 4.1.2). */ ?>
		<div class="app-description-toggle-show" role="button" tabindex="0" aria-expanded="false"><?php p($l->t("Show description …"));?></div>
		<div class="app-description-toggle-hide hidden" role="button" tabindex="0" aria-expanded="true"><?php p($l->t("Hide description …"));?></div>

		{{#if missingMinOwnCloudVersion}}
			<div class="app-dependencies">
				<p><?php p($l->t('This app has no minimum server version assigned. This will be an error in version 11 and later.')); ?></p>
			</div>
		{{else}}
			{{#if missingMaxOwnCloudVersion}}
				<div class="app-dependencies">
					<p><?php p($l->t('This app has no maximum server version assigned. This will be an error in version 11 and later.')); ?></p>
				</div>
			{{/if}}
		{{/if}}

		{{#unless canInstall}}
		<div class="app-dependencies">
		<p><?php p($l->t('This app cannot be installed because the following dependencies are not fulfilled:')); ?></p>
		<ul class="missing-dependencies">
		{{#each missingDependencies}}
		<li>{{this}}</li>
		{{/each}}
		</ul>
		</div>
		{{/unless}}

		{{#if active}}
		<span class="groups-enable">
			<input type="checkbox" class="groups-enable__checkbox checkbox" id="groups_enable-{{id}}"/>
			<label for="groups_enable-{{id}}"><?php p($l->t('Enable only for specific groups')); ?></label>
		</span>
		<br />
		<?php /* Die Vorlage wird je App einmal gerendert - eine feste id war damit
				 so oft im Dokument wie es Apps gibt (4.1.1). Muster wie oben:
				 id je App, gemeinsame Klasse fuer das Skript (admin-apps.js). */ ?>
		<input type="hidden" id="group_select-{{id}}" class="group_select" title="<?php p($l->t('All')); ?>" style="width: 200px">
		{{/if}}
		{{#if canUnInstall}}
		<input class="uninstall" type="submit" value="<?php p($l->t('Uninstall App')); ?>" data-appid="{{id}}" />
		{{/if}}

		<div class="warning hidden"></div>

		</div>
	</script>

	<div class="oco-apps-kopf">
		<?php /* Die Filter arbeiten auf der bereits geladenen Liste, nicht auf
				 dem Katalog: umschalten kostet keine Anfrage. Die Zaehler
				 stehen im Knopf, damit man vor dem Klick weiss, was einen
				 erwartet. */ ?>
		<div class="oco-apps-filter" role="group" aria-label="<?php p($l->t('Filter apps')); ?>">
			<button type="button" class="oco-chip oco-chip--filter oco-chip--on oco-apps-chip" data-filter="alle" aria-pressed="true">
				<?php p($l->t('All')); ?> <span class="oco-apps-zahl"></span>
			</button>
			<button type="button" class="oco-chip oco-chip--filter oco-apps-chip" data-filter="an" aria-pressed="false">
				<?php p($l->t('Enabled')); ?> <span class="oco-apps-zahl"></span>
			</button>
			<button type="button" class="oco-chip oco-chip--filter oco-apps-chip" data-filter="aus" aria-pressed="false">
				<?php p($l->t('Disabled')); ?> <span class="oco-apps-zahl"></span>
			</button>
		</div>

		<div class="oco-apps-suche">
			<label for="oco-apps-suchfeld" class="hidden-visually"><?php p($l->t('Search apps')); ?></label>
			<input type="search" id="oco-apps-suchfeld" placeholder="<?php p($l->t('Search apps')); ?>">
		</div>
	</div>
	<div id="apps-list" class="icon-loading"></div>
	<div id="apps-list-empty" class="hidden emptycontent emptycontent-search">
		<div class="icon-search"></div>
		<h2><?php p($l->t('No apps found for your version')) ?></h2>
	</div>
</div>
