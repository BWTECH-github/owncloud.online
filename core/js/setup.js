var dbtypes;
$(document).ready(function() {
	dbtypes={
		sqlite:!!$('#hasSQLite').val(),
		mysql:!!$('#hasMySQL').val(),
		postgresql:!!$('#hasPostgreSQL').val(),
		oracle:!!$('#hasOracle').val()
	};

	$('#selectDbType').buttonset();
	// change links inside an info box back to their default appearance
	$('#selectDbType p.info a').button('destroy');

	if($('#hasSQLite').val()){
		$('#use_other_db').hide();
		$('#use_oracle_db').hide();
	} else {
		$('#sqliteInformation').hide();
	}
	$('#adminlogin').change(function(){
		$('#adminlogin').val($.trim($('#adminlogin').val()));
	});
	$('#sqlite').click(function() {
		$('#use_other_db').slideUp(250);
		$('#use_oracle_db').slideUp(250);
		$('#sqliteInformation').show();
		$('#dbname').attr('pattern','[0-9a-zA-Z$_-]+');
	});

	$('#mysql,#pgsql').click(function() {
		$('#use_other_db').slideDown(250);
		$('#use_oracle_db').slideUp(250);
		$('#sqliteInformation').hide();
		$('#dbname').attr('pattern','[0-9a-zA-Z$_-]+');
	});

	$('#oci').click(function() {
		$('#use_other_db').slideDown(250);
		$('#use_oracle_db').show(250);
		$('#sqliteInformation').hide();
		$('#dbname').attr('pattern','[0-9a-zA-Z$_-.]+');
	});

	$('input[checked]').trigger('click');

	$('#showAdvanced').click(function(e) {
		e.preventDefault();
		var offen = $(this).attr('aria-expanded') !== 'true';
		$(this).attr('aria-expanded', offen ? 'true' : 'false');
		$('#datadirContent, #databaseBackend, #databaseField').toggle(offen);
	});
	$("form").submit(function(){
		$('button#submit')
			.addClass('icon-loading-small')
			.css('opacity', '1');

		// Save form parameters
		var post = $(this).serializeArray();

		// Show spinner while finishing setup
		$('.float-spinner').show(250);

		// Disable inputs
		$(':submit', this).attr('disabled','disabled');
		$('input', this).addClass('ui-state-disabled').attr('disabled','disabled');
		// only disable buttons if they are present
		if($('#selectDbType').find('.ui-button').length > 0) {
			$('#selectDbType').buttonset('disable');
		}
		// tipsy wird nirgends geladen - nur der Staerkebalken wird blass.
		$('.strengthify-wrapper')
			.css('-ms-filter', '"progid:DXImageTransform.Microsoft.Alpha(Opacity=30)"')
			.css('filter', 'alpha(opacity=30)')
			.css('opacity', .3);

		// Create the form
		var form = $('<form>');
		form.attr('action', $(this).attr('action'));
		form.attr('method', 'POST');

		for(var i=0; i<post.length; i++){
			var input = $('<input type="hidden">');
			input.attr(post[i]);
			form.append(input);
		}

		// Submit the form
		form.appendTo(document.body);
		form.submit();
		return false;
	});

	// Expand latest db settings if page was reloaded on error
	var currentDbType = $('input[type="radio"]:checked').val();

	if (currentDbType === undefined){
		$('input[type="radio"]').first().click();
	}

	// Mit SQLite bleiben Speicher und Datenbank zugeklappt, sonst offen; aria-expanded folgt.
	var zugeklappt = currentDbType === 'sqlite' ||
		(dbtypes.sqlite && currentDbType === undefined);
	if (zugeklappt) {
		$('#datadirContent, #databaseBackend, #databaseField').hide();
		$('.float-spinner').hide();
	}
	$('#showAdvanced').attr('aria-expanded', zugeklappt ? 'false' : 'true');

	$('#adminpass').strengthify({
		zxcvbn: OC.linkTo('core','vendor/zxcvbn/dist/zxcvbn.js'),
		titles: [
			t('core', 'Very weak password'),
			t('core', 'Weak password'),
			t('core', 'So-so password'),
			t('core', 'Good password'),
			t('core', 'Strong password')
		],
		drawTitles: true,
		// Text unter dem Balken statt schwebender Blase: die Blase lag ueber
		// dem Link "Storage & database" und verdeckte ihn.
		tilesOptions: { tooltip: false, element: true },
		// Der Balken gehoert HINTER die Feldhuelle, nicht zwischen Feld und
		// Auge - sonst zerreisst er den Umschalter.
		$addAfter: $('#adminpass').closest('.password-field')
	});
	// Die Staerke aendert sich waehrend des Tippens: als Statusmeldung
	// angesagt, nicht als stummer Text.
	$('div[data-strengthifyFor="adminpass"] .strengthify-tiles').attr('role', 'status');
});
