<?php /** @var $l \OCP\IL10N */ ?>
<?php $_['appNavigation']->printPage(); ?>
<div id="app-content">
	<?php /* EIN Ansichtsbehaelter. Welche Ansicht darin steht, sagt
			 data-view - die Kennung gehoert nicht in die Element-Kennung,
			 sonst braeuchte jede Ansicht ihren eigenen Behaelter, und im
			 Dokument staenden acht Elemente mit derselben Kennung
			 (#filestable, #fileList, #dir ...). Beim Wechsel baut
			 js/navigation.js den Inhalt hier ab und neu auf. */ ?>
	<div id="app-content-view" class="viewcontainer" data-view="<?php p($_['activeView']) ?>">
	<?php print_unescaped($_['activeContent']) ?>
	</div>
	<div id="searchresults" class="hidden"></div>
</div><!-- closing app-content -->

<!-- config hints for javascript -->
<input type="hidden" name="filesApp" id="filesApp" value="1" />
<input type="hidden" name="usedSpacePercent" id="usedSpacePercent" value="<?php p($_['usedSpacePercent']); ?>" />
<input type="hidden" name="owner" id="owner" value="<?php p($_['owner']); ?>" />
<input type="hidden" name="ownerDisplayName" id="ownerDisplayName" value="<?php p($_['ownerDisplayName']); ?>" />
<input type="hidden" name="fileNotFound" id="fileNotFound" value="<?php p($_['fileNotFound']); ?>" />
<?php if (!$_['isPublic']) :?>
<input type="hidden" name="mailNotificationEnabled" id="mailNotificationEnabled" value="<?php p($_['mailNotificationEnabled']) ?>" />
<input type="hidden" name="mailPublicNotificationEnabled" id="mailPublicNotificationEnabled" value="<?php p($_['mailPublicNotificationEnabled']) ?>" />
<input type="hidden" name="socialShareEnabled" id="socialShareEnabled" value="<?php p($_['socialShareEnabled']) ?>" />
<input type="hidden" name="allowShareWithLink" id="allowShareWithLink" value="<?php p($_['allowShareWithLink']) ?>" />
<?php /* Stand frueher als data-allow-public-upload an der Tabelle #filestable.
		 Das ging nur, solange die Ansicht "Alle Dateien" ihre eigene Tabelle
		 hatte und im Dokument als erste stand: $('#filestable') traf sie auch
		 dann, wenn eine andere Ansicht sichtbar war. Mit einem Behaelter gibt
		 es genau eine Tabelle - und die der Freigabe-Ansichten kennt diese
		 Einstellung nicht. Sie gehoert ohnehin hierher, zu den uebrigen
		 Servereinstellungen der Seite. */ ?>
<input type="hidden" name="publicUploadEnabled" id="publicUploadEnabled" value="<?php p($_['publicUploadEnabled']) ?>" />
<input type="hidden" name="defaultFileSorting" id="defaultFileSorting" value="<?php p($_['defaultFileSorting']) ?>" />
<input type="hidden" name="defaultFileSortingDirection" id="defaultFileSortingDirection" value="<?php p($_['defaultFileSortingDirection']) ?>" />
<input type="hidden" name="showHiddenFiles" id="showHiddenFiles" value="<?php p($_['showHiddenFiles']); ?>" />
<input type="hidden" name="detailsPinned" id="detailsPinned" value="<?php p($_['detailsPinned']); ?>" />
<?php endif;
