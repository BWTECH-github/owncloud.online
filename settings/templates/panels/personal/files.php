<?php
script('settings', 'panels/files');
?>
<div id="files-panel" class="section">
	<h2><?php p($l->t('Files')); ?></h2>
	<p>
		<input id="showhiddenfilesToggle" class="checkbox" type="checkbox"<?php if ($_['showHidden']) {
			print_unescaped(' checked="checked"');
		} ?>>
		<label for="showhiddenfilesToggle"><?php p($l->t('Show hidden files')); ?></label>
	</p>
	<p>
		<label for="webdavurl"><?php p($l->t('WebDAV')); ?></label>
		<?php /* Ein mehrzeiliges Feld: die Adresse bricht um, statt bei 390
				 Pixeln am Ende abgeschnitten zu stehen (settings/css/settings.css). */ ?>
		<textarea id="webdavurl" readonly="readonly" rows="1" spellcheck="false"><?php p($_['webdavUrl']); ?></textarea>
	</p>
	<em><?php print_unescaped($l->t('Use this address to <a href="%s" target="_blank" rel="noreferrer">access your Files via WebDAV</a>', [link_to_docs(\OCP\Constants::DOCS_USER_WEB_DAV)])); ?></em>
</div>
