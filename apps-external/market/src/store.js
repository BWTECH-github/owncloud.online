import { createStore } from "vuex";
import Axios from "axios";
import _ from "underscore";
import { gettext as t } from "./gettext";

// Modified by BW-Tech GmbH for owncloud.online (PHP 8.4).

const state = {

    config: {},

    categories: {
        loading: false,
        failed: false,
        records: {}
    },

    applications: {
        loading: false,
        failed: false,
        records: {}
    },

    localApps: {
        loading: false,
        failed: false,
        records: []
    },

    bundles: {
        loading: false,
        failed: false,
        records: {}
    },

    apikey : {
        key : null,
        hasKey : false,
        loading: false,
        valid : undefined,
        changeable : false
    },

    // Stand des Support-Vertrags (state, label, message, rows vom Server)
    keyStatus: {
        loading: false,
        data: null,
        catalogReloaded: false
    },

    // Kontakt für Support-Verträge (email, url, title, text vom Server)
    support: null,

    // Live search query, applied to name + summary + description + categories
    searchQuery: "",

    processing: [],
    // Welche Aktion gerade läuft (id -> install | update | uninstall): Text am Knopf
    processingRoutes: {},
    installed: [],
    // Vom Server bestätigter Stand der letzten Minuten (id -> { app, until }),
    // siehe SET_APPLICATIONS
    recent: {}
};

// Apply the search filter to a list of applications.
// Match only against id, name and summary so short queries like "log" do not
// drag in every app that mentions "log" inside its long description.
function matchesSearch (application, query) {
    if (!query) {
        return true;
    }
    const needle = String(query).trim().toLowerCase();
    if (!needle) {
        return true;
    }
    const id = String(application.id || "").toLowerCase();
    const name = String(application.name || "").toLowerCase();
    const summary = String(application.summary || "").toLowerCase();
    if (id.indexOf(needle) !== -1 || name.indexOf(needle) !== -1) {
        return true;
    }
    if (needle.length >= 4 && summary.indexOf(needle) !== -1) {
        return true;
    }
    return false;
}

// Retrieve computed values from state.
const getters = {

	config (state) {
		return state.config;
	},

    categories (state) {
        return state.categories.records;
    },

    category: (state) => (id) => {
        return _.find(state.categories.records, function (category) {
            return category.id == id;
        });
    },

    searchQuery (state) {
        return state.searchQuery;
    },

    applications: (state) => (category) => {
        const all = _.values(state.applications.records);
        const filtered = all.filter(function (application) {
            if (!matchesSearch(application, state.searchQuery)) {
                return false;
            }
            if (category === undefined) {
                return true;
            }
            return _.contains(application.categories, category);
        });
        return filtered;
    },

    installedApplications (state) {
        return _.filter(state.applications.records, "installed");
    },

    localApplications (state) {
        return state.localApps.records.filter(function (application) {
            return matchesSearch(application, state.searchQuery);
        });
    },

    applicationsByLicense: (state) => (license) => {
        return _.filter(state.applications.records, function (application) {
            if (application.release) {
                return application.release.license === license;
            }
        });
    },

    bundles: (state) => {
        return state.bundles.records;
    },

    application: (state) => (id) => {
        const remote = _.find(state.applications.records, function (application) {
            return application.id == id;
        });
        if (remote) {
            return remote;
        }
        // Fallback auf lokal installierte Apps: rein lokale Apps (z.B.
        // theme-owncloudonline, oco_selfservice, audit_log) stehen nicht im
        // Remote-Katalog — ohne diesen Fallback rendert die Detailseite leer.
        return _.find(state.localApps.records, function (application) {
            return application.id == id;
        });
    },

    updateList: (state) => {
        return _.filter(state.applications.records, function (application) {
            return application.updateInfo === true;
        });
    },

    apikey (state) {
        return state.apikey;
    }
};

// Manipulate from the current state.
const mutations = {

	CONFIG (state, changes) {
		state["config"] = changes;
	},

    LOADING_APPLICATIONS (state) {
        _.extend(state["applications"], {
            loading: true,
            failed: false
        })
    },

    FAILED_APPLICATIONS (state) {
        _.extend(state["applications"], {
            loading: false,
            failed: true,
            records: {}
        })
    },

    FINISH_APPLICATIONS (state) {
        _.extend(state["applications"], {
            loading: false,
            failed: false
        })
    },

    SET_APPLICATIONS (state, content) {
        // Ein Katalog, der kurz nach einer Aktion eintrifft, kann von einem
        // Webknoten stammen, der die Änderung noch nicht sieht (gemessen am
        // 02.12.2026: „nicht installiert“ direkt nach der Installation, die
        // Oberfläche zeigte wieder „Installieren“). Der vom Server bestätigte
        // Stand der letzten Minuten geht deshalb vor.
        const jetzt = Date.now();
        const recent = state.recent;
        if (_.isArray(content)) {
            content = content.map((app) => {
                const merk = app && recent[app.id];
                return (merk && merk.until > jetzt) ? _.extend({}, app, merk.app) : app;
            });
        }
        _.extend(state["applications"], {
            records: content
        })
    },

    // Stand einer App aus der Antwort auf install, update oder uninstall -
    // vom Knoten, der die Aktion ausgeführt hat.
    CONFIRM_APPLICATION (state, payload) {
        const id = payload.id;
        const felder = payload.app || {};
        state.recent = _.extend({}, state.recent, { [id]: { app: felder, until: Date.now() + 180000 } });
        const records = state.applications.records;
        if (_.isArray(records)) {
            state.applications.records = records.map((app) => (app && app.id === id) ? _.extend({}, app, felder) : app);
        }
    },

    LOADING_LOCAL_APPS (state) {
        _.extend(state["localApps"], {
            loading: true,
            failed: false
        })
    },

    FAILED_LOCAL_APPS (state) {
        _.extend(state["localApps"], {
            loading: false,
            failed: true,
            records: []
        })
    },

    FINISH_LOCAL_APPS (state) {
        _.extend(state["localApps"], {
            loading: false,
            failed: false
        })
    },

    SET_LOCAL_APPS (state, content) {
        _.extend(state["localApps"], {
            records: content
        })
    },

    SET_BUNDLES (state, content) {
        _.extend(state["bundles"], {
            records: content
        })
    },

	LOADING_BUNDLES (state) {
		_.extend(state["bundles"], {
			loading: true,
			failed: false
		})
	},

	FINISH_BUNDLES (state) {
		_.extend(state["bundles"], {
			loading: false,
			failed: false
		})
	},

	FAILED_BUNDLES (state) {
		_.extend(state["bundles"], {
			loading: false,
			failed: true,
			records: {}
		})
	},

    LOADING_CATEGORIES (state) {
        _.extend(state["categories"], {
            loading: true,
            failed: false,
            records: {}
        })
    },

    FAILED_CATEGORIES (state) {
        _.extend(state["categories"], {
            loading: false,
            failed: true,
            records: {}
        })
    },

    FINISH_CATEGORIES (state) {
        _.extend(state["categories"], {
            loading: false,
            failed: false
        })
    },

    SET_CATEGORIES (state, content) {
        _.extend(state["categories"], {
            records: content
        })
    },

    SET_SEARCH_QUERY (state, query) {
        state.searchQuery = query || "";
    },

    START_PROCESSING (state, payload) {
        const id = _.isArray(payload) ? payload[0] : payload;
        state["processing"].push(id)
        if (_.isArray(payload)) {
            state.processingRoutes = _.extend({}, state.processingRoutes, { [id]: payload[1] });
        }
    },

    FINISH_PROCESSING (state, id) {
        state["processing"] = _.without(state["processing"], id);
        state.processingRoutes = _.omit(state.processingRoutes, id);
    },

    SET_APPLICATION_INSTALLED (state, id) {
        // Neues Array statt push: hält die Liste duplikatfrei und feuert den
        // Navigation-Rebuild-Watcher in App.vue trotzdem bei jeder Operation.
        state["installed"] = _.union(state["installed"], [id]);
    },

    SET_APPLICATION_UNINSTALLED (state, id) {
        state["installed"] = _.without(state["installed"], id);
    },

    APIKEY (state, changes) {
        _.extend(state["apikey"], changes);
    },

    KEY_STATUS (state, changes) {
        _.extend(state["keyStatus"], changes);
    },

    SUPPORT (state, support) {
        state.support = support;
    },
};

// Laufende oder erledigte Abfrage des Support-Kontakts (FETCH_SUPPORT)
let supportRequest = null;

// Zuletzt gesehener Stempel des Katalogs und der Zeitgeber dazu (WATCH_CATALOG)
let catalogStamp = null;
let catalogWatch = null;

// Request content from the remote API.
const actions = {
    INVALIDATE_CACHE (context, options) {
        const silent = options && options.silent === true;

        return Axios.post(OC.generateUrl("/apps/market/cache/invalidate"),
            {}, {
                headers: {
                    requesttoken: OC.requestToken
                }
            }
        ).then((response) => {
            if (!silent) {
                UIkit.notification(response.data.message, {
                    status: "success",
                    pos: "bottom-right"
                });
            }

            return Promise.all([
                context.dispatch("FETCH_APPLICATIONS"),
                context.dispatch("FETCH_LOCAL_APPS")
            ]);

        }).catch((error) => {
            const response = error && error.response ? error.response : {};
            const data = response.data || {};

            if (!silent) {
                UIkit.notification(data.message || t("Could not refresh the market cache."), {status:"danger", pos: "bottom-right"});
            }

            return Promise.reject(error);
        })
    },

    REFRESH_MARKET (context) {
        // Nur neu laden, NICHT den 24h-Server-Cache leeren: Invalidierung
        // gibt es ausschließlich über den expliziten Refresh-Button
        // (INVALIDATE_CACHE); nach Install/Uninstall invalidiert der Server
        // seinen Cache ohnehin selbst.
        return Promise.all([
            context.dispatch("FETCH_APPLICATIONS"),
            context.dispatch("FETCH_LOCAL_APPS")
        ]).catch(() => {
            // Fehler werden bereits in den FETCH_*-Actions als Notification
            // angezeigt — hier nur unhandled rejections vermeiden.
        });
    },

    // Fragt alle 30 Sekunden, ob der Marktplatz einen neuen Katalog hat, und
    // lädt ihn dann nach: Eine neue App oder Version erscheint, ohne dass
    // jemand die Seite neu lädt. Ruht, solange der Tab nicht zu sehen ist,
    // und fragt beim Zurückkommen sofort.
    WATCH_CATALOG (context) {
        const fragen = () => {
            if (document.hidden) {
                return;
            }
            Axios.get(OC.generateUrl("/apps/market/catalog/stamp"), {
                headers: {
                    requesttoken: OC.requestToken
                }
            }).then((response) => {
                const stempel = response.data ? response.data.stamp : null;
                if (typeof stempel !== "string" || stempel === "") {
                    return;
                }
                const neu = catalogStamp !== null && stempel !== catalogStamp;
                catalogStamp = stempel;
                if (neu) {
                    context.dispatch("REFRESH_MARKET");
                    context.dispatch("FETCH_CATEGORIES");
                    if (Object.keys(context.state.bundles.records || {}).length > 0) {
                        context.dispatch("FETCH_BUNDLES");
                    }
                }
            }).catch(() => {
                // Der Marktplatz antwortet gerade nicht: beim nächsten Mal wieder.
            });
        };
        if (catalogWatch === null) {
            catalogWatch = window.setInterval(fragen, 30000);
            document.addEventListener("visibilitychange", fragen);
        }
        fragen();
    },

    UPDATE_SEARCH (context, query) {
        context.commit("SET_SEARCH_QUERY", query);
    },

    PROCESS_APPLICATION (context, payload) {
        let id           = payload[0];
        let route        = payload[1];
        let options      = (payload[2]) ? payload[2] : false;

        context.commit("START_PROCESSING", [id, route]);

        let data = (options.version) ? {'toVersion' : options.version} : {};

        return Axios.post(OC.generateUrl("/apps/market/apps/{id}/" + route, {id}),
            data, {
                headers: {
                    requesttoken: OC.requestToken
                }
            }
        ).then((response) => {
			const antwort = response.data || {};
			context.commit("CONFIRM_APPLICATION", { id, app: antwort.app || { installed: route !== "uninstall" } });
			if (!options.suppressRefetch) {
				context.dispatch("REFRESH_MARKET");
			}

			if (!options.suppressNotifications) {
				UIkit.notification(response.data.message, {
					status: "success",
					pos: "bottom-right"
				});
			}

			context.commit("FINISH_PROCESSING", id);
			if (route === "uninstall") {
				context.commit("SET_APPLICATION_UNINSTALLED", id);
			} else {
				context.commit("SET_APPLICATION_INSTALLED", id);
			}

        }).catch((error) => {
            const response = (error && error.response) ? error.response : {};
            const data = response.data || {};

            // Ohne Antwort (Zeitüberschreitung, abgebrochene Verbindung) kann
            // die Aktion auf dem Server trotzdem fertig geworden sein: erst
            // nachsehen, dann melden. Der Knopf bleibt so lange beschäftigt;
            // AWAIT_APPLICATION gibt ihn in jedem Fall wieder frei.
            if (!(error && error.response) && (route === "install" || route === "uninstall")) {
                return context.dispatch("AWAIT_APPLICATION", { id, route, options });
            }

            // FINISH_PROCESSING vor allem anderen: der Button-Spinner darf
            // nie dauerhaft hängen bleiben.
            context.commit("FINISH_PROCESSING", id);

            // „Bereits installiert“: Die Anzeige war veraltet, nicht die
            // Aktion falsch. Stand übernehmen, statt nur zu melden und
            // „Installieren“ stehen zu lassen.
            if (route === "install" && response.status === 409 && data.code === "already_installed") {
                context.commit("CONFIRM_APPLICATION", { id, app: data.app || { installed: true } });
                context.commit("SET_APPLICATION_INSTALLED", id);
                if (!options.suppressNotifications) {
                    UIkit.notification(data.message, { status: "primary", pos: "bottom-right" });
                }
                if (!options.suppressRefetch) {
                    context.dispatch("REFRESH_MARKET");
                }
                return;
            }

            if (!options.suppressNotifications) {
                UIkit.notification(data.message || t("Could not complete the operation."), {
                    status:"danger",
                    pos: "bottom-right"
                });
            }

            return Promise.reject(response);
        })
    },

    // Fragt nach einer Aktion ohne Antwort den Stand der App ab, bis er zum
    // erwarteten Ergebnis passt (höchstens 20-mal im Abstand von 3 Sekunden).
    AWAIT_APPLICATION (context, payload) {
        const id = payload.id;
        const options = payload.options || {};
        const erwartet = payload.route === "install";
        let versuche = 0;

        const fragen = () => Axios.get(OC.generateUrl("/apps/market/apps/{id}", {id}))
            .then((response) => {
                const app = response.data || {};
                if (!!app.installed !== erwartet) {
                    throw new Error("pending");
                }
                context.commit("CONFIRM_APPLICATION", { id, app });
                context.commit("FINISH_PROCESSING", id);
                context.commit(erwartet ? "SET_APPLICATION_INSTALLED" : "SET_APPLICATION_UNINSTALLED", id);
                if (!options.suppressRefetch) {
                    context.dispatch("REFRESH_MARKET");
                }
            })
            .catch(() => {
                versuche++;
                if (versuche >= 20) {
                    context.commit("FINISH_PROCESSING", id);
                    if (!options.suppressNotifications) {
                        UIkit.notification("Could not complete the operation.", {status: "danger", pos: "bottom-right"});
                    }
                    return Promise.reject({});
                }
                return new Promise((weiter) => setTimeout(weiter, 3000)).then(fragen);
            });

        return fragen();
    },

    FETCH_APPLICATIONS (context) {
        context.commit("LOADING_APPLICATIONS");

        return Axios.get(OC.generateUrl("/apps/market/apps"))
            .then((response) => {
                context.commit("SET_APPLICATIONS", response.data);
                context.commit("FINISH_APPLICATIONS")
            })
            .catch((error) => {
                const response = error && error.response ? error.response : {};
                const data = response.data || {};
                UIkit.notification(data.message || t("Could not load apps from the market."), {status:"danger", pos: "bottom-right"});
                context.commit("FAILED_APPLICATIONS");
                return Promise.reject(error);
            });
    },

    FETCH_LOCAL_APPS (context) {
        context.commit("LOADING_LOCAL_APPS");

        // enabled + disabled getrennt abfragen: robust gegen ältere
        // Controller-Kopien (Bundle-Deployments), bei denen ein unbekanntes
        // state='all' fälschlich als "disabled" gefiltert würde.
        return Promise.all([
            Axios.get(OC.generateUrl("/apps/market/installed-apps/enabled")),
            Axios.get(OC.generateUrl("/apps/market/installed-apps/disabled"))
        ]).then((responses) => {
            const records = {};
            responses.forEach((response) => {
                const apps = Array.isArray(response.data) ? response.data : [];
                apps.forEach((app) => {
                    if (app && app.id) {
                        records[app.id] = app;
                    }
                });
            });

            const apps = _.values(records).sort(function (first, second) {
                return String(first.name || first.id).localeCompare(String(second.name || second.id));
            });

            context.commit("SET_LOCAL_APPS", apps);
            context.commit("FINISH_LOCAL_APPS");
        }).catch((error) => {
            const response = error && error.response ? error.response : {};
            const data = response.data || {};
            UIkit.notification(data.message || t("Could not load installed apps."), {status:"danger", pos: "bottom-right"});
            context.commit("FAILED_LOCAL_APPS");
        });
    },

    REQUEST_LICENSE_KEY (context) {
        return Axios.post(OC.generateUrl("/apps/market/request-license-key-from-market"), {}, {
            headers: {
                requesttoken: OC.requestToken
            }
        })
            .then((response) => {
                context.dispatch('FETCH_CONFIG');
                UIkit.notification(response.data.message, {
                    status : "success",
                    pos    : "bottom-right"
                });
            })
            .catch((error) => {
                const response = (error && error.response) ? error.response : {};
                const data = response.data || {};
                UIkit.notification(data.message || t("Could not request a license key."), {
                    status : "danger",
                    pos    : "bottom-right"
                });

				return Promise.reject(response);
			});
    },

    INSTALL_BUNDLE (context, payload) {

        let count = payload.length;

        let install = (i) => {

            if (payload[i]) {
                context.dispatch('PROCESS_APPLICATION', [payload[i].id, 'install', { suppressNotifications: true, suppressRefetch: true }])
                .then( () => {
					console.info( payload[i].id + ' installed successfully.')
				})
                .catch( () => {
					console.warn( payload[i].id + ' installation failed.')
				})
                .then( () => {
					install(++i);
                });
            }
            else {
				context.dispatch('REFRESH_MARKET');
            }
        };

        install(0);
    },

    FETCH_BUNDLES (context) {
        context.commit("LOADING_BUNDLES");

        Axios.get(OC.generateUrl("/apps/market/bundles"))
            .then((response) => {
                context.commit("SET_BUNDLES", response.data);
                context.commit("FINISH_BUNDLES")
            })
            .catch((error) => {
                context.commit("FAILED_BUNDLES");
                const response = (error && error.response) ? error.response : {};
                const data = response.data || {};
                UIkit.notification(data.message || t("Could not load bundles from the market."), {status:"danger", pos: "bottom-right"});
            });
    },

    FETCH_CATEGORIES (context) {
        context.commit("LOADING_CATEGORIES")

        // Zurückgeben, damit App.vue auf die Antwort warten kann
        return Axios.get(OC.generateUrl("/apps/market/categories"))
            .then((response) => {
                context.commit("SET_CATEGORIES", response.data);
                context.commit("FINISH_CATEGORIES")
            })
            .catch((error) => {
                context.commit("FAILED_CATEGORIES");
                const response = (error && error.response) ? error.response : {};
                const data = response.data || {};
                UIkit.notification(data.message || t("Could not load categories from the market."), {status:"danger", pos: "bottom-right"});
            });
    },

    FETCH_APIKEY (context, callback) {
        context.commit("APIKEY", {"loading": true });
        Axios.get(OC.generateUrl("/apps/market/apikey"))
            .then((response) => {
                context.commit("APIKEY", {
                    "key"        : response.data.apiKey,
                    "hasKey"     : response.data.hasKey === true || !!response.data.apiKey,
                    "changeable" : response.data.changeable,
                    "loading"    : false,
                    "processing" : false
				});

				if (typeof callback === 'function')
					callback(response.data);
            })
            .catch((error) => {
				context.commit("APIKEY", {"loading": false });

				if (typeof callback === 'function')
					callback(error);
            });
    },

    FETCH_CONFIG (context) {
        return Axios.get(OC.generateUrl("/apps/market/config"))
            .then((response) => {
                context.commit("CONFIG", response.data);
            })
            .catch((error) => {
                const response = (error && error.response) ? error.response : {};
                const data = response.data || {};
                UIkit.notification(data.message || t("Could not load the market configuration."), {
                    status:"danger",
                    pos: "bottom-right"
                });
            });
    },

    WRITE_APIKEY (context, payload) {
        let key = payload;
        context.commit("APIKEY", {"loading": true });
        Axios.put(OC.generateUrl("/apps/market/apikey"),
            {
                "apiKey" : key
            }, {
                headers: {
                    requesttoken: OC.requestToken
                }
            }
        ).then((response) => {
            const data = response.data || {};
            // Der Server meldet einen abgelehnten Schlüssel mit valid: false;
            // der Meldungstext ist übersetzt und taugt nicht zum Vergleich.
            if (data.valid === false) {
                context.commit("APIKEY", {
                    "loading": false,
                    "valid"  : false
                });
            }
            else {
                context.commit("APIKEY", {"valid" : true });
                context.dispatch("FETCH_APIKEY");
                context.dispatch("REFRESH_MARKET");
                context.dispatch("FETCH_CATEGORIES");
                context.dispatch("FETCH_BUNDLES");
            }
            context.commit("KEY_STATUS", {"loading": false, "data": data.status || null});
        }).catch((error) => {
            context.commit("APIKEY", {"loading" : false });
        })
    },

    FETCH_KEY_STATUS (context) {
        context.commit("KEY_STATUS", {"loading": true});
        return Axios.get(OC.generateUrl("/apps/market/apikey/status"), {
                headers: {
                    requesttoken: OC.requestToken
                }
            })
            .then((response) => {
                context.commit("KEY_STATUS", {"loading": false, "data": response.data});
                // Gilt der Vertrag, zeigt der Katalog aber noch Schlösser, kann
                // er aus der Zeit vor einer Zulassung stammen: einmal frisch laden.
                const valid = ["active", "expiring"].indexOf(response.data && response.data.state) !== -1;
                if (valid && !context.state.keyStatus.catalogReloaded && _.some(context.state.applications.records, "locked")) {
                    context.commit("KEY_STATUS", {"catalogReloaded": true});
                    return context.dispatch("INVALIDATE_CACHE", {silent: true}).catch(() => {});
                }
            })
            .catch((error) => {
                const response = (error && error.response) ? error.response : {};
                const data = response.data || {};
                // Ohne Antwort übersetzt die Oberfläche Zustand und Meldung selbst.
                context.commit("KEY_STATUS", {
                    "loading": false,
                    "data": {
                        "state": "unknown",
                        "label": "",
                        "message": data.message || "",
                        "failed": true,
                        "rows": []
                    }
                });
            });
    },

    FETCH_SUPPORT (context) {
        // Detailseite und Dialog fragen oft gleichzeitig: nur eine Anfrage.
        supportRequest = supportRequest || Axios.get(OC.generateUrl("/apps/market/support"))
            .then((response) => {
                context.commit("SUPPORT", response.data);
                return response.data;
            })
            .catch(() => {
                // Ohne Antwort bleibt der Knopf mit der bekannten Adresse.
                const fallback = {
                    "email": "support@owncloudonline.com",
                    "url": "https://owncloud.online",
                    "title": "",
                    "text": ""
                };
                context.commit("SUPPORT", fallback);
                return fallback;
            });
        return supportRequest;
    },

    // Nach Installieren, Aktualisieren oder Entfernen einer App die
    // App-Einträge der Seitenleiste nachführen.
    //
    // Der Kern teilt die Navigation auf (TemplateLayout::groupNavigation):
    // in #apps steht fest nur Start, alle übrigen Apps stehen in der
    // aufklappbaren Gruppe „Menü“ (#oco-apps-liste). „Dateien“ (steht als
    // „Alle Dateien“ bei den Ansichten) und der Markt (steht in der
    // Administration) fehlen dort bewusst. Neu gebaut wird nur die Gruppe, mit
    // derselben Auswahl und im Markup von core/templates/layout.user.php:
    // data-id braucht die App guests, aria-current die Sprachausgabe.
    REBUILD_NAVIGATION() {
        Axios.get(OC.filePath('settings', 'ajax', 'navigationdetect.php'),
            {
                headers: {
                    requesttoken: OC.requestToken
                }
            }
        ).then((response) => {
            let $liste = $('#oco-apps-liste');
            // Ohne Gruppe (noch keine App mit eigenem Eintrag) gibt es nichts
            // nachzuführen – der Kern baut sie beim nächsten Seitenaufruf.
            if (!$liste.length) {
                return;
            }

            let feste = $('#apps li[data-id]').map(function () {
                return $(this).attr('data-id');
            }).get().concat(['files', 'market']);

            // Ziele, die eine App ihrem Eintrag erst im Browser gibt (Selfservice
            // öffnet das Portal in einem neuen Fenster), gehen mit dem Neubau
            // sonst verloren.
            let fenster = {};
            $liste.find('li[data-id] > a[target]').each(function () {
                fenster[$(this).parent().attr('data-id')] = {
                    "target" : $(this).attr('target'),
                    "rel" : $(this).attr('rel') || 'noopener noreferrer'
                };
            });

            $liste.empty();
            _.each(response.data.nav_entries, function (e) {
                if (_.contains(feste, e.id)) {
                    return;
                }
                let $link = $('<a>', { "href" : e.href }),
                    $icon = $('<img>', { "src" : e.icon, "alt" : "", "aria-hidden" : "true" }),
                    $name = $('<span>', { "text" : e.name });

                if (e.active) {
                    $link.addClass('active').attr('aria-current', 'page');
                }
                if (fenster[e.id]) {
                    $link.attr(fenster[e.id]);
                }

                $('<li>', { "data-id" : e.id || '' })
                    .append($link.append($icon, $name))
                    .appendTo($liste);
            });

            // Hinweis „öffnet in neuem Fenster“ wie beim Seitenaufbau
            if (window.OCO && typeof window.OCO.markNewWindowLinks === 'function') {
                window.OCO.markNewWindowLinks($liste[0]);
            }
        }).catch(() => {
            // Seitenleiste bleibt dann, wie sie ist; beim nächsten
            // Seitenaufruf baut der Kern sie ohnehin neu.
        })
    }
};

export default createStore({
    state,
    getters,
    mutations,
    actions
})
