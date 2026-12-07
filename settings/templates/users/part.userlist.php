<table id="userlist" class="hascontrols grid" data-groups="<?php p($_['allGroups']);?>">
	<thead>
		<tr>
		<?php if ($_['enableAvatars']): ?>
			<?php /* Kein leerer Spaltenkopf: die Bildspalte bekommt einen Namen,
					 sichtbar bleibt sie leer (1.3.1, wie headerRemove). */ ?>
			<th id="headerAvatar" scope="col"><span class="hidden-visually"><?php p($l->t('Profile picture')); ?></span></th>
		<?php endif; ?>
			<th id="headerName" scope="col"><?php p($l->t('Username'))?></th>
			<th id="headerDisplayName" scope="col"><?php p($l->t('Full Name')); ?></th>
			<?php /* Spalten nach Wichtigkeit: Was man in jeder Zeile braucht
					 (Gruppen, Status, Kontingent), steht vorn und passt bei
					 1440 Pixeln ohne waagerechtes Rollen in die Karte. E-Mail,
					 Gruppenadministration und Passwort folgen dahinter; Löschen
					 und „Mehr“ kleben am rechten Rand und bleiben immer
					 erreichbar (settings/css/settings.css). */ ?>
			<th id="headerGroups" scope="col"><?php p($l->t('Groups')); ?></th>
			<th class="enabled" scope="col"><?php p($l->t('Enabled')); ?></th>
			<th class="quota" id="headerQuota" scope="col"><?php p($l->t('Quota')); ?></th>
			<?php /* Die Belegung steht in einer eigenen Spalte, nicht unter dem
					 Auswahlfeld: dort schob sie das Feld aus der Mitte und die
					 Zeile in die Hoehe. Die Klasse "quota" ist Absicht - die
					 Sichtbarkeitsschalter fassen $("#userlist .quota") und
					 nehmen die neue Spalte damit ohne Zutun mit. */ ?>
			<th class="quota usage" id="headerUsage" scope="col"><?php p($l->t('Used')); ?></th>
			<th class="mailAddress" scope="col"><?php p($l->t('Email')); ?></th>
		<?php if (\is_array($_['subadmins']) || $_['subadmins']): ?>
			<th id="headerSubAdmins" scope="col"><?php p($l->t('Group Admin for')); ?></th>
		<?php endif;?>
			<th class="password" id="headerPassword" scope="col"><?php p($l->t('Password')); ?></th>
			<th class="storageLocation" scope="col"><?php p($l->t('Storage Location')); ?></th>
			<th class="userBackend" scope="col"><?php p($l->t('User Backend')); ?></th>
			<th class="lastLogin" scope="col"><?php p($l->t('Last Login')); ?></th>
                        <th class="creationTime" scope="col"><?php p($l->t('Creation Time')); ?></th>
			<th id="headerResendInvitationEmail" scope="col"><span class="hidden-visually"><?php p($l->t('Resend invitation email')); ?></span>&nbsp;</th>
			<th id="headerRemove" scope="col"><span class="hidden-visually"><?php p($l->t('Delete')); ?></span>&nbsp;</th>
		</tr>
	</thead>
	<tbody>
		<!-- the following <tr> is used as a template for the JS part -->
		<tr style="display:none">
		<?php if ($_['enableAvatars']): ?>
			<td class="avatar"><div class="avatardiv"></div></td>
		<?php endif; ?>
			<?php /* Leer mit Absicht: das ist die versteckte Vorlagenzeile, den
					 Anmeldenamen traegt settings/js/users/users.js beim Klonen ein
					 (UserList.add). Eine Sprachausgabe sieht die Zelle nie leer -
					 die Zeile selbst ist display:none und wird nie gezeigt,
					 sondern nur kopiert. */ ?>
			<th class="name" scope="row"></th>
			<?php /* Die Stifte waren <img> in einer Zelle, auf der ein
					 Klick-Zuhoerer liegt: mit der Maus zu bedienen, mit der
					 Tastatur nicht erreichbar. Als <button> tragen sie Rolle,
					 Fokus und Tastendruck von Haus aus; der Klick steigt
					 weiter zur Zelle, der vorhandene Zuhoerer bleibt also
					 unangetastet. Das Symbol darin ist Schmuck (alt=""), den
					 Namen traegt der Knopf. */ ?>
			<td class="displayName"><span></span> <button type="button" class="action"
				aria-label="<?php p($l->t("change full name"))?>" title="<?php p($l->t("change full name"))?>"><img alt=""
				src="<?php p(image_path('core', 'actions/rename.svg'))?>"/></button>
			</td>
			<?php /* Rolle, tabindex und Zustand wie im Anlegen-Formular: ohne
					 sie liess sich die Gruppenzugehoerigkeit eines bestehenden
					 Kontos mit der Tastatur nicht aendern. Der Name der Spalte
					 steht im Kopf, hier steht er noch einmal am Knopf - sonst
					 heisst er in der Elementliste nur "Schaltflaeche". Zusammen mit
					 den sichtbaren Gruppen („Gruppen: Technik“, WCAG 2.5.3), siehe
					 UserList._updateGroupListLabel(). */ ?>
			<td class="groups"><div class="groupsListContainer multiselect button" role="button" tabindex="0"
				aria-haspopup="listbox" aria-expanded="false"
				aria-label="<?php p($l->t('Groups'))?>"
				data-name="<?php p($l->t('Groups'))?>"
				><span class="title groupsList"></span><span class="icon-triangle-s"></span></div>
			</td>
			<td class="enabled">
				<input type="checkbox" class="isEnabled" checked="checked">
			</td>
			<td class="quota">
				<select class="quota-user" data-inputtitle="<?php p($l->t('Please enter storage quota (ex: "512 MB" or "12 GB")')) ?>">
					<option	value='default'>
						<?php p($l->t('Default'));?>
					</option>
					<option value='none'>
						<?php p($l->t('Unlimited'));?>
					</option>
					<?php foreach ($_['quota_preset'] as $preset):?>
						<option value='<?php p($preset);?>'>
							<?php p($preset);?>
						</option>
					<?php endforeach;?>
					<option value='other' data-new>
						<?php p($l->t('Other'));?> ...
					</option>
				</select>
			</td>
			<td class="quota usage">
				<div class="oco-quota-bar hidden">
					<div class="oco-bar"><span></span></div>
					<div class="oco-bar-text"></div>
				</div>
			</td>
			<td class="mailAddress"><span></span><div class="loading-small hidden"></div> <button type="button" class="action"
				aria-label="<?php p($l->t('change email address'))?>" title="<?php p($l->t('change email address'))?>"><img alt=""
				src="<?php p(image_path('core', 'actions/rename.svg'))?>"/></button>
			</td>
		<?php if (\is_array($_['subadmins']) || $_['subadmins']): ?>
			<td class="subadmins"><div class="groupsListContainer multiselect button" role="button" tabindex="0"
				aria-haspopup="listbox" aria-expanded="false"
				aria-label="<?php p($l->t('Group Admin for'))?>"
				data-name="<?php p($l->t('Group Admin for'))?>"
				><span class="title groupsList"></span><span class="icon-triangle-s"></span></div>
			</td>
		<?php endif;?>
			<td class="password"><span>●●●●●●●</span> <button type="button" class="action"
				aria-label="<?php p($l->t("set new password"))?>" title="<?php p($l->t("set new password"))?>"><img alt=""
				src="<?php print_unescaped(image_path('core', 'actions/rename.svg'))?>"/></button>
			</td>
			<td class="storageLocation"></td>
			<td class="userBackend"></td>
			<td class="lastLogin"></td>
                        <td class="creationTime"></td>
			<td class="resendInvitationEmail"></td>
			<td class="remove"></td>
		</tr>
	</tbody>
</table>
<?php /* Leerzustand der Liste.

		 Filterte man auf einen Begriff ohne Treffer oder waehlte eine Gruppe
		 ohne Mitglieder, blieb unter der Kopfzeile eine leere weisse Flaeche
		 stehen - kein Satz, kein Hinweis; die Seite sah kaputt aus. Der
		 Kasten steht hier im Markup, damit er nicht bei jedem Aufbau neu
		 zusammengesetzt werden muss; gefuellt und ein-/ausgeblendet wird er
		 in settings/js/users/users.js (UserList._leerzustand).

		 role="status": die Liste wird ohne Seitenwechsel ausgetauscht - ohne
		 Live-Region erfaehrt eine Sprachausgabe nichts davon (WCAG 4.1.3). */ ?>
<div id="userlist-empty" class="emptycontent emptycontent-search hidden" role="status" aria-live="polite">
	<div class="icon-search"></div>
	<p class="oco-leer-titel"></p>
	<p class="oco-leer-hinweis"></p>
</div>
