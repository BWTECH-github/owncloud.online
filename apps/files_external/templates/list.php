<?php /** @var $l \OCP\IL10N */ ?>
<div id="controls">
	<div id="file_action_panel"></div>
</div>

<div id="emptycontent" class="hidden">
	<div class="icon-external"></div>
	<h2><?php p($l->t('No external storage configured')); ?></h2>

	<?php
		$userId = \OC::$server->getUserSession()->getUser()->getUID();
		if (\OC::$server->getGroupManager()->isAdmin($userId)) {
			echo 	'<p><a href="' .
				link_to('', 'index.php/settings/admin?sectionid=storage') .
				'">' .
				$l->t('You can add external storages in the storage settings') .
				'</a></p>';
		} else {
			echo 	'<p><a href="' .
				link_to('', 'index.php/settings/personal?sectionid=storage') .
				'">' .
				$l->t('You can add external storages in the storage settings') .
				'</a></p>';
		}
?>
</div>

<input type="hidden" name="dir" value="" id="dir">

<table id="filestable">
	<thead>
		<tr>
			<th id='headerName' scope="col" class="hidden column-name">
				<div id="headerName-container">
					<button type="button" class="name sort columntitle" data-sort="name"><span><?php p($l->t('Name')); ?></span><span class="sort-indicator"></span></button>
				</div>
			</th>
			<th id="headerBackend" scope="col" class="hidden column-backend">
				<button type="button" class="backend sort columntitle" data-sort="backend"><span><?php p($l->t('Storage type')); ?></span><span class="sort-indicator"></span></button>
			</th>
			<th id="headerScope" scope="col" class="hidden column-scope column-last">
				<button type="button" class="scope sort columntitle" data-sort="scope"><span><?php p($l->t('Scope')); ?></span><span class="sort-indicator"></span></button>
			</th>
		</tr>
	</thead>
	<tbody id="fileList">
	</tbody>
	<tfoot>
	</tfoot>
</table>
