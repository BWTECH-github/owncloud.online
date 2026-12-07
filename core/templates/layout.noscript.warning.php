<noscript>
	<div id="nojavascript">
		<?php /* Ohne Verweis: er führte über http auf eine fremde Seite. Wie man
				 JavaScript einschaltet, sagt der eigene Browser; der Satz sagt,
				 was zu tun ist. Genutzt wird der vorhandene Text ohne die
				 Verweismarken. */ ?>
		<p><?php p(\str_replace(
			['{linkstart}', '{linkend}'],
			['', ''],
			$l->t('This application requires JavaScript for correct operation. Please {linkstart}enable JavaScript{linkend} and reload the page.')
		)); ?></p>
	</div>
</noscript>
