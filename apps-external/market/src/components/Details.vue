<template lang="pug">
	div
		.uk-position-fixed.uk-position-center(v-show="loading", uk-spinner, uk-icon="icon: spinner")
		.uk-card.uk-card-default.bwt-detail(v-if="!failed && application").uk-animation-slide-top-small
			.bwt-detail__hero(:style="heroStyle")
				.bwt-detail__hero-overlay
					router-link.bwt-detail__back(:to="{ name: 'index' }", :aria-label="t('Back')")
						span(uk-icon="icon: arrow-left")
					div.bwt-detail__hero-meta
						span.bwt-tile__category(v-if="application.categories && application.categories[0]")
							span(uk-icon="icon: tag; ratio: 0.7")
							span(:lang="primaryCategoryLang") {{ primaryCategoryLabel }}
						h1.bwt-detail__title {{ application.name }}
						.bwt-detail__rating(v-if="application.rating")
							rating(:rating="application.rating")

			.uk-card-body.bwt-detail__body
				.bwt-lock(v-if="application.locked")
					span.bwt-lock__icon(uk-icon="icon: lock", aria-hidden="true")
					div
						p.bwt-lock__title {{ supportTitle }}
						p.bwt-lock__text {{ application.installed ? t('Updates are available with a support contract.') : supportText }}
						p.bwt-lock__reason(v-if="lockReason") {{ lockReason }}
						a.bwt-lock__link(v-if="supportUrl", :href="supportUrl", target="_blank", rel="noopener noreferrer") {{ supportHost }}

				.article(v-html="markdown(application.description)")

				table.uk-table.uk-table-divider.uk-table-responsive.uk-table-justify(v-if="!processing && !loading")
					tr
						th
							span {{ t('Developer') }}

						th
							span {{ t('Version') }}

						th(v-if="details.created")
							span {{ t('Release date') }}

						th
							span {{ t('License') }}

					tr
						td
							a(v-if="publisher.isPagePublic", :href="publisher.url", target="_blank") {{ publisher.name }}
							span(v-else) {{ publisher.name }}

						td {{ details.version }}

						td(v-if="details.created") {{ formatDate(details.created) }}

						td {{ license }}

				.uk-alert-primary(v-if="updateable && !processing && !loading", uk-alert)
					button.uk-alert-close(type="button", uk-close, :aria-label="t('Close')")
					div(v-for="update in releases")
						strong {{ t('Version %{version} available', {version: update.version}) }}&nbsp;
						span {{ t('published on ') }} {{ formatDate(update.created) }}.&nbsp;
						a(:href="application.marketplace", target="_blank") {{ t('Get more info') }}
						.bwt-update-changelog(v-if="update.changelog", v-html="markdown(update.changelog)")
						.uk-alert.uk-alert-danger(v-if="!update.canInstall")
							ul(v-if="!update.canInstall").uk-list
								li(v-for="dependency in update.missingDependencies")
									span(uk-icon="icon: warning; ratio: 0.75").uk-margin-small-right
									| {{ dependency }}
							p.uk-text-small
								t.missingDep

			.uk-card-footer
				div(v-if="processing || loading")
					button.uk-button.uk-button-primary.uk-align-right.uk-margin-remove-bottom.uk-margin-small-left.uk-position-relative(disabled)
						.uk-position-small.uk-position-center-left(uk-spinner, uk-icon="icon: spinner; ratio: 0.8")
						| &nbsp;&nbsp;&nbsp;&nbsp; {{ processingLabel }}

				div(v-else-if="isLocalOnly")
					span.uk-text-muted.uk-align-right.uk-margin-remove-bottom {{ t('Installed locally') }}

				//- Ohne Support-Vertrag: anfragen statt installieren; Deinstallieren bleibt.
				div(v-else-if="application.locked")
					a.uk-button.uk-button-primary.uk-align-right.uk-margin-remove-bottom.uk-margin-small-left(:href="mailto")
						| {{ t('Request a support contract') }}
					button.uk-button.uk-button-default.uk-align-right.uk-margin-remove-bottom.uk-margin-small-left(v-if="installed && application.id !== 'market'", :disabled="processing", @click="uninstall")
						| {{ t('uninstall') }}

				div(v-else-if="!application.downloadable")
					a.uk-button.uk-button-secondary.uk-align-right.uk-margin-remove-bottom.uk-margin-small-left.uk-position-relative(:href="application.marketplace", target="_blank")
						| {{ t('view in marketplace') }}

				div(v-else)
					// Install
					div(v-if="!installed")
						button.uk-button.uk-button-primary.uk-align-right.uk-margin-remove-bottom.uk-margin-small-left.uk-position-relative(:disabled="processing || !installable", @click="install")
							| {{ t('install') }}

					// Uninstall
					div(v-else-if="application.id !== 'market'")
						button.uk-button.uk-button-default.uk-align-right.uk-margin-remove-bottom.uk-margin-small-left(:disabled="processing", @click="uninstall")
							| {{ t('uninstall') }}

					// Update
					div(v-if="updateable && releases.length > 1").uk-button-group.uk-align-right.uk-margin-remove-bottom.uk-margin-small-left.uk-position-relative
						button.uk-button.uk-button-primary._multiupdate-button(:disabled="processing", @click="update")
							| {{ t('Update to') }} {{ releases[updateVersion].version }}
						.uk-inline
							button.uk-button.uk-button-primary._multiupdate-dropdown(:disabled="processing", :aria-label="t('Choose version')", aria-haspopup="true")
								span(uk-icon='icon:  triangle-down')
							div(uk-dropdown='mode: click; boundary: ! .uk-button-group; boundary-align: true; pos: top-center;')._multiupdate-uikit-element
								ul.uk-nav.uk-dropdown-nav
									li(v-for="(release, rid) in releases")
										//- Ohne href war dieser Eintrag überhaupt nicht ansteuerbar: weder mit
										//- der Tabtaste noch für eine Sprachausgabe. Er führt nirgendwohin,
										//- sondern wählt eine Fassung - deshalb role="button". Den Druck auf
										//- die Leertaste ergänzt der Kern zentral (OCO.wireButtonAnchors); der
										//- Handler hängt am document und greift damit auch für diesen erst
										//- später von Vue erzeugten Knoten.
										a(href="#", role="button", @click.prevent="setUpdateVersion(rid)") {{ t('version') }} {{ release.version }}

					div(v-else-if="updateable && releases.length === 1")
						button.uk-button.uk-button-primary.uk-align-right.uk-margin-remove-bottom.uk-margin-small-left.uk-position-relative(:disabled="processing", @click="update")
							| {{ t('update') }}

</template>
<script>

	// Modified by BW-Tech GmbH for owncloud.online (PHP 8.4).

	import Mixins from '../mixins.js'
	import Rating from './Rating.vue'
	import _ from 'underscore'

	export default {
		mixins: [Mixins],
		components: {
			Rating
		},
		data () {
			return {
				// Key of releases array
				// if length exceeds 1
				updateVersion : 0
			}
		},
		mounted () {
			// Bei direktem Aufruf der Detail-Route (Deep-Link/Reload) ist die
			// Liste der lokal installierten Apps evtl. noch nicht geladen —
			// ohne sie fällt die application-Auflösung für rein lokale Apps
			// (z.B. theme-owncloudonline) ins Leere und die Seite bliebe leer.
			const local = this.$store.state.localApps;
			if (!local.loading && (!local.records || local.records.length === 0)) {
				this.$store.dispatch('FETCH_LOCAL_APPS');
			}
		},
		watch: {
			locked: {
				immediate: true,
				handler (locked) {
					if (locked) {
						this.$store.dispatch('FETCH_SUPPORT');
					}
				}
			},
			// Mit Schlüssel und trotzdem Schloss: den Grund beim Marktplatz
			// erfragen, statt die App kommentarlos gesperrt zu zeigen.
			needsKeyStatus: {
				immediate: true,
				handler (needed) {
					if (needed) {
						this.$store.dispatch('FETCH_KEY_STATUS');
					}
				}
			}
		},
		computed: {
			locked () {
				return !!(this.application && this.application.locked);
			},
			needsKeyStatus () {
				const keyStatus = this.$store.state.keyStatus;
				return this.locked && this.$store.state.apikey.hasKey && !keyStatus.data && !keyStatus.loading;
			},
			support () {
				return this.$store.state.support || {};
			},
			supportTitle () {
				return this.support.title || this.t('Support contract');
			},
			supportText () {
				return this.support.text || this.t('Available with a support contract.');
			},
			supportUrl () {
				return this.support.url || '';
			},
			// Link-Text ohne Schema und Schrägstrich am Ende: „owncloud.online“
			supportHost () {
				return this.supportUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '');
			},
			mailto () {
				return this.supportMailto(this.$store.state.support, this.t('Support contract') + ': ' + this.application.name);
			},
			lockReason () {
				const status = this.$store.state.keyStatus.data;
				if (!this.$store.state.apikey.hasKey || !status) {
					return '';
				}
				if (status.state === 'active' || status.state === 'expiring') {
					return this.t('Your support contract does not include this app.');
				}
				return status.message || status.label || '';
			},
			loading() {
				return this.$store.state.applications.loading
			},
			failed() {
				return this.$store.state.applications.failed
			},
			application() {
				if (this.failed) {
					return []
				}
				return this.$store.getters.application(this.$route.params.id)
			},
			screenshot () {
				const shots = this.application && this.application.screenshots;
				return Array.isArray(shots) && shots.length ? shots[0].url : null;
			},
			heroStyle () {
				if (!this.screenshot) {
					return {
						background: 'linear-gradient(135deg, var(--bwt-brand) 0%, var(--bwt-accent) 100%)'
					}
				}
				return { backgroundImage: `url("${this.screenshot}")` }
			},
			primaryCategoryLabel () {
				const categories = this.application && this.application.categories;
				const id = Array.isArray(categories) && categories.length ? categories[0] : '';
				const category = this.$store.getters.category(id) || { id };
				return this.categoryLabel(category);
			},
			primaryCategoryLang () {
				const categories = this.application && this.application.categories;
				const id = Array.isArray(categories) && categories.length ? categories[0] : '';
				return this.categoryLang(this.$store.getters.category(id) || { id });
			},
			publisher () {
				const publisher = this.application && this.application.publisher;
				if (publisher) {
					return publisher;
				}
				// Lokal installierte Apps liefern statt eines publisher-Objekts
				// nur ein author-Feld (String oder {name}).
				const author = this.application && this.application.author;
				const authorName = _.isObject(author) ? (author.name || author['@value']) : author;
				return {
					name: authorName || this.t('Unknown'),
					url: '#',
					isPagePublic: false
				}
			},

			// App ist nur lokal installiert (nicht im Remote-Katalog): kein
			// Marktplatz-Link, kein Install/Update — nur Info + ggf. Deinstallation.
			isLocalOnly () {
				return !!this.application
					&& !this.application.release
					&& !this.application.downloadable
					&& !this.application.marketplace;
			},
			installed() {
				return this.application.installed && !this.processing
			},
			installable() {
				return this.application.release && this.application.release.canInstall && !this.installed && !this.processing
			},
			updateable() {
				// Rein lokale Apps haben keine echten Update-Daten (der Controller
				// liefert updateInfo als leeres Array) — sonst würde der
				// Update-Button auf undefined-Releases zugreifen und crashen.
				if (this.isLocalOnly) {
					return false;
				}
				const info = this.application.updateInfo;
				const hasInfo = info !== false
					&& !(Array.isArray(info) && info.length === 0);
				return this.application.installed && hasInfo && this.releases.length > 0;
			},

			// Any kind of installing, updating or uninstalling process
			processing() {
				return _.contains(this.$store.state.processing, this.application.id)
			},

			// Was gerade läuft, in Worten: Eine Installation dauert auf einem
			// Netzlaufwerk leicht eine halbe Minute, „Lade“ sagte nicht, ob
			// noch etwas geschieht.
			processingLabel() {
				const route = this.$store.state.processingRoutes[this.application.id];
				if (route === 'install') {
					return this.t('Installing … this can take up to a minute');
				}
				if (route === 'update') {
					return this.t('Updating … this can take up to a minute');
				}
				if (route === 'uninstall') {
					return this.t('Removing …');
				}
				return this.t('loading');
			},

			details () {
				if (this.installed) {
					if (this.application.installInfo)
						return this.application.installInfo
					// Lokal installierte App ohne installInfo: Version steht
					// direkt am App-Objekt (aus appinfo/info.xml).
					if (this.application.version)
						return { version: this.application.version }
					return false
				}
				else {
					if (this.application.release)
						return this.application.release
					return false
				}
			},

			license () {
				if (this.installed) {
					if (this.application.installInfo)
						return this.application.installInfo.licence;
					// Lokal installierte App: licence direkt am App-Objekt.
					return this.application.licence || this.application.license || false;
				}
				else {
					if (this.application.release)
						return this.application.release.license;
					return false
				}
			},

			releases () {
				// Nur echte Release-Objekte behalten: false UND undefined/null
				// herausfiltern (lokale Apps haben weder minor- noch majorUpdate),
				// damit der Update-Button nie auf undefined.version zugreift.
				return _.filter([
					this.application.minorUpdate,
					this.application.majorUpdate
				], function (release) {
					return !!release;
				});
			}
		},
		methods: {
			formatDate (unixtime) {
				return moment(unixtime).format('ll');
			},
			install () {
				this.$store.dispatch('PROCESS_APPLICATION', [this.application.id, 'install'])
			},
			uninstall () {
				UIkit.modal.confirm(this.t('Are you sure you want to remove <strong>%{appName}</strong> from your system?', {appName : this.application.name }), {
					center : true,
					escClose : true,
					// Der Knopf nennt, was er tut, statt „OK“
					i18n : { ok : this.t('Remove') }
				}).then(() => {
					this.$store.dispatch('PROCESS_APPLICATION', [this.application.id, 'uninstall'])
				}, function () {
					return null
				});
			},
			update () {
				if (this.releases.length > 1) {
					this.$store.dispatch('PROCESS_APPLICATION', [this.application.id, 'update', {'version' : this.releases[this.updateVersion].version}]);
				} else {
					this.$store.dispatch('PROCESS_APPLICATION', [this.application.id, 'update']);
				}
			},
			setUpdateVersion (version) {
				UIkit.dropdown('._multiupdate-uikit-element').hide();
				this.updateVersion = parseInt(version);
			}
		}
	}
</script>

<style lang="scss" scoped>
	@import "../styles/variables-theme";

	main {
		position: relative;
	}

	.bwt-detail {
		width: 100%;
		max-width: none;
		margin: 0;
		overflow: hidden;
	}

	.bwt-detail__body {
		padding: 1.75rem 2rem 1.5rem !important;
	}

	:deep(.uk-card-footer) {
		padding: 1.25rem 2rem 1.5rem;
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	@media (max-width: 640px) {
		.bwt-detail__body {
			padding: 1.25rem 1rem 1rem !important;
		}

		:deep(.uk-card-footer) {
			padding: 1rem 1rem 1.25rem;
		}
	}

	.bwt-detail__hero {
		position: relative;
		min-height: 280px;
		background-size: cover;
		background-position: center;
	}

	.bwt-detail__hero-overlay {
		position: relative;
		min-height: 280px;
		padding: 1.6rem 2rem 1.8rem;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 1rem;
		background: linear-gradient(90deg, rgba(15, 23, 42, 0.9) 0%, rgba(15, 23, 42, 0.72) 56%, rgba(15, 23, 42, 0.42) 100%);
		color: #ffffff;
	}

	.bwt-detail__back {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border-radius: var(--bwt-radius-pill);
		background: rgba(255, 255, 255, 0.16);
		color: #ffffff;
		backdrop-filter: blur(6px);
		text-decoration: none;
		transition: background-color var(--bwt-transition);

		&:hover {
			background: rgba(255, 255, 255, 0.28);
			color: #ffffff;
		}
	}

	.bwt-detail__hero-meta {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		max-width: 760px;
	}

	.bwt-detail__title {
		font-size: 2.25rem;
		font-weight: 700;
		letter-spacing: 0;
		margin: 0;
		color: #ffffff !important;
		line-height: 1.12;
		text-shadow: 0 2px 16px rgba(0, 0, 0, 0.35);
	}

	.bwt-detail__hero-meta .bwt-tile__category {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0;
		font-weight: 600;
		width: fit-content;
		max-width: 100%;
		padding: 0.25rem 0.55rem;
		border-radius: var(--bwt-radius-pill);
		background: rgba(255, 255, 255, 0.16);
		color: #ffffff;
		overflow-wrap: anywhere;
	}

	.article {
		max-width: none;
		font-size: 0.98rem;
		line-height: 1.7;
		color: var(--bwt-text);

		:deep(h2),
		:deep(h3),
		:deep(h4) {
			margin: 1.6rem 0 0.75rem;
			letter-spacing: 0;
		}

		:deep(p),
		:deep(ul),
		:deep(ol) {
			margin-top: 0.75rem;
			margin-bottom: 0.75rem;
		}
	}

	.bwt-lock {
		display: flex;
		align-items: flex-start;
		gap: 0.85rem;
		margin: 0 0 1.5rem;
		padding: 1rem 1.1rem;
		border: 1px solid #c7d2fe;
		border-radius: var(--bwt-radius-sm);
		background: var(--bwt-brand-soft);
		color: var(--bwt-text);
		line-height: 1.5;

		p {
			margin: 0;
		}
	}

	.bwt-lock__icon {
		flex: none;
		margin-top: 2px;
		color: var(--bwt-brand-strong);
	}

	.bwt-lock__title {
		font-weight: 700;
	}

	.bwt-lock__reason {
		margin-top: 0.5rem !important;
		font-weight: 600;
	}

	.bwt-lock__link {
		display: inline-block;
		margin-top: 0.5rem;
	}

	.bwt-update-changelog {
		margin-top: 0.65rem;
		padding: 0.75rem 0.85rem;
		background: rgba(255, 255, 255, 0.65);
		border: 1px solid var(--bwt-border-soft);
		border-radius: var(--bwt-radius-sm);
		line-height: 1.55;
	}

	@media (max-width: 640px) {
		.bwt-detail__hero,
		.bwt-detail__hero-overlay {
			min-height: 230px;
		}

		.bwt-detail__hero-overlay {
			padding: 1.2rem;
			background: linear-gradient(180deg, rgba(15, 23, 42, 0.88) 0%, rgba(15, 23, 42, 0.68) 100%);
		}

		.bwt-detail__title {
			font-size: 1.65rem;
		}
	}

	.bwt-detail__rating {
		display: inline-flex;
	}

	.uk-label {
		font-size: .75rem;
	}

	._multiupdate-button {
		padding-right: 5px;
	}

	._multiupdate-dropdown {
		padding-left: 10px;
		padding-right: 10px;
	}
</style>
