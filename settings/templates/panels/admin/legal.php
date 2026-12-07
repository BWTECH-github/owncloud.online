<?php
/**
 * @var array $_
 * @var \OCP\IL10N $l
 * @var OC_Defaults $theme
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-18.
 * Changes:
 *   - widen legal imprint/privacy URL fields so the full URL is readable
 */
script('settings', 'panels/legal');
?><div class="section">
	<style>
		.section p > label[for^="legal_"] { display: block; margin-bottom: 4px; font-weight: 600; }
		#legal_imprint, #legal_privacy_policy { width: 100%; max-width: 520px; box-sizing: border-box; }
	</style>
	<h2 class="app-name"><?php p($l->t('Legal'));?></h2>
	<?php /* Die Meldungsfelder tragen role/aria-live statisch: eine Live-Region
			 muss vor der ersten Meldung im Dokument stehen (4.1.3).
			 role="alert": seit der Pruefung der Adresse landet auch eine
			 Ablehnung in diesen Feldern, und die darf nicht untergehen. */ ?>
	<p>
		<label for="legal_imprint"><?php p($l->t('Imprint URL:')); ?></label>
		<input type="text" name="legal_imprint" id="legal_imprint" placeholder="<?php p($l->t('Imprint URL'))?>"
			   value='<?php p($_['legal_imprint']) ?>' />
		<span id="legal_imprint_msg" class="msg" role="alert" aria-live="assertive" aria-atomic="true"></span>
	</p>
	<p>
		<label for="legal_privacy_policy"><?php p($l->t('Privacy Policy URL:')); ?></label>
		<input type="text" name="legal_privacy_policy" id="legal_privacy_policy" placeholder="<?php p($l->t('Privacy Policy URL'))?>"
		   value='<?php p($_['legal_privacy_policy']) ?>' />
		<span id="legal_privacy_policy_msg" class="msg" role="alert" aria-live="assertive" aria-atomic="true"></span>
	</p>
</div>
