/*
 * Dynamic Group Entities
 *
 * A dashboard card that shows the members of a group, and keeps showing
 * them as the group changes. Pick where the members come from:
 *   - a group, helper or any entity that lists other entities
 *   - one or more labels
 *   - one or more areas or floors
 *   - one or more entity types (domains)
 * The members are worked out again every time Home Assistant hands the card
 * new data, so adding an entity to the group, tagging a new entity with the
 * label or moving a device into the area changes the card straight away,
 * with no reload and no editing.
 *
 * Each member can have its own name, icon, colours, attribute and tap
 * action. Members are shown as a list, buttons, tiles or chips.
 *
 * The file is split into: shared helpers, working out the members, the card,
 * the card editor and registration.
 */

const VERSION = "1.0.0";

const CARD_TYPE = "dynamic-group-entities";

// Config keys that choose the members, one per source type. A group (or
// any entity that lists other entities) is picked with `entity`.
const SOURCE_KEYS = {
  group: "entity",
  scene: "scene",
  zone: "zone",
  device: "device",
  label: "label",
  area: "area",
  floor: "floor",
  domain: "domain",
};

// States that mean an entity is switched off or idle.
const INACTIVE_STATES = new Set([
  "off", "closed", "locked", "idle", "standby", "not_home", "docked",
  "inactive", "disarmed", "paused", "stopped", "unknown", "none", "clear",
]);

// Domains that get a lit-up colour when active. Others stay neutral unless
// a colour is chosen, so a row of sensors doesn't all light up.
const COLOURED_DOMAINS = new Set([
  "light", "switch", "fan", "input_boolean", "binary_sensor", "cover",
  "lock", "media_player", "climate", "humidifier", "automation", "siren",
  "vacuum", "alarm_control_panel", "person", "device_tracker", "remote",
  "group", "update", "valve", "water_heater", "lawn_mower", "script",
  "schedule", "timer",
]);

// Colour names offered by Home Assistant's colour picker.
const NAMED_COLOURS = new Set([
  "primary", "accent", "disabled", "red", "pink", "purple", "deep-purple",
  "indigo", "blue", "light-blue", "cyan", "teal", "green", "light-green",
  "lime", "yellow", "amber", "orange", "deep-orange", "brown", "light-grey",
  "grey", "dark-grey", "blue-grey",
]);

// Domains that switch on and off when tapped.
const TOGGLE_DOMAINS = new Set([
  "light", "switch", "fan", "input_boolean", "automation", "humidifier",
  "siren", "remote", "group",
]);

// Domains that get a button instead of a switch in the list, with the
// Home Assistant text key and the fallback wording for each.
const RUN_BUTTONS = {
  script: ["ui.card.script.run", "Run"],
  scene: ["ui.card.scene.activate", "Activate"],
  button: ["ui.card.button.press", "Press"],
  input_button: ["ui.card.button.press", "Press"],
};

const HOLD_MS = 500;

// How many entities are drawn at once when a big list first appears.
const BATCH_SIZE = 40;

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

// Turns a single value, a list or nothing into a clean list, so options
// can be written either way in YAML.
function toList(value) {
  if (value === undefined || value === null || value === "") return [];
  return (Array.isArray(value) ? value : [value]).filter((v) => v !== "" && v != null);
}

// Works out which sources a config uses, in the order written. `source` can
// be one name or a list. Older configs wrote "entity" for a group, and a
// config with only an entity picked counts as a group too.
function sourcesOf(config) {
  const list = toList(config.source).map((name) => (name === "entity" ? "group" : name));
  const known = [...new Set(list)].filter((name) => name in SOURCE_KEYS);
  if (!known.length && config.entity) return ["group"];
  return known;
}

// The first source, used for the title and the starter text.
function sourceOf(config) {
  return sourcesOf(config)[0] || "";
}

// Entity Extras adds entities that stand in for Entities card row types, and
// marks each with an ee_type attribute. Divider, spacer and section are drawn
// as separators when they sit in a group. Every one of them, web link
// included, is kept out of the lists built from labels, areas and so on.
const SEPARATOR_TYPES = new Set(["divider", "spacer", "section"]);

// Returns "divider", "spacer" or "section" for those entities, otherwise "".
function separatorKind(stateObj) {
  const type = stateObj?.attributes?.ee_type;
  return SEPARATOR_TYPES.has(type) ? type : "";
}

// Returns the part of an entity id before the dot.
function domainOf(entityId) {
  return entityId.split(".")[0];
}

// Turns a colour from the config into something CSS understands: a colour
// name from Home Assistant's picker becomes its theme variable, anything
// else (hex, rgb, a variable) is used as written.
function cssColour(colour) {
  if (!colour) return "";
  if (NAMED_COLOURS.has(colour)) return `var(--${colour}-color)`;
  return colour;
}

// Removes empty values from an object so saved YAML stays tidy.
function clean(obj) {
  const out = {};
  for (const [key, value] of Object.entries(obj || {})) {
    if (value === "" || value === undefined || value === null || value === false) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

// Lets the page know something was picked, in the shape Home Assistant
// expects, so it opens the more-info dialog and the like.
function fire(node, type, detail) {
  node.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

/* ------------------------------------------------------------------ */
/* Working out the members                                             */
/* ------------------------------------------------------------------ */

// Lists the entities inside the chosen entities. Whatever the user picked is
// always opened up (a group, a light group, a scene, an automation). Groups
// found inside it are opened too, up to a few levels, so a group of groups
// still gives one flat list.
function expandEntities(states, ids, depth, seen, deps) {
  const out = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (deps) deps.push([id, states[id]]);
    const members = states[id]?.attributes?.entity_id;
    const isGroup = domainOf(id) === "group";
    if (Array.isArray(members) && (depth === 0 || isGroup) && depth < 5) {
      out.push(...expandEntities(states, members, depth + 1, seen, deps));
    } else if (depth > 0) {
      out.push(id);
    }
  }
  return out;
}

// Lists the entities in some areas, counting an entity as being in its
// device's area when it has no area of its own.
function entitiesInAreas(hass, areaIds) {
  const out = [];
  for (const entry of Object.values(hass.entities || {})) {
    const area = entry.area_id || (entry.device_id && hass.devices?.[entry.device_id]?.area_id);
    if (area && areaIds.has(area)) out.push(entry.entity_id);
  }
  return out;
}

// Lists the entities that carry any of the labels, directly or through
// their device or area, which is how Home Assistant treats labels itself.
function entitiesWithLabels(hass, labels) {
  const wanted = new Set(labels);
  const has = (item) => Array.isArray(item?.labels) && item.labels.some((l) => wanted.has(l));
  const devices = new Set(
    Object.values(hass.devices || {}).filter(has).map((d) => d.id),
  );
  const areas = new Set(
    Object.values(hass.areas || {}).filter(has).map((a) => a.area_id),
  );
  const out = entitiesInAreas(hass, areas);
  for (const entry of Object.values(hass.entities || {})) {
    if (has(entry) || (entry.device_id && devices.has(entry.device_id))) out.push(entry.entity_id);
  }
  return out;
}

// Works out which entities belong in the card right now. This runs when the
// group, labels or areas change, which is what keeps the card dynamic. When
// a deps list is passed, it is filled with the [id, state] pairs the answer
// depends on, so the caller can tell when it needs asking again. Returns the
// ids, plus a message when there is nothing to show.
function resolveSource(hass, config, source, deps) {
  const states = hass.states || {};
  let ids = [];
  let message = "";

  if (source === "group" || source === "scene") {
    const chosen = toList(config[SOURCE_KEYS[source]]);
    const noun = source === "group" ? "group" : "scene";
    if (!chosen.length) message = `Pick a ${noun} to show.`;
    else if (!chosen.some((id) => states[id])) message = `${chosen[0]} was not found.`;
    else ids = expandEntities(states, chosen, 0, new Set(), deps);
  } else if (source === "zone") {
    const zones = toList(config.zone);
    if (!zones.length) message = "Pick a zone to show.";
    else {
      if (deps) zones.forEach((id) => deps.push([id, states[id]]));
      ids = zones.flatMap((id) => states[id]?.attributes?.persons || []);
    }
  } else if (source === "device") {
    const devices = new Set(toList(config.device));
    if (!devices.size) message = "Pick a device to show.";
    else {
      ids = Object.values(hass.entities || {})
        .filter((entry) => devices.has(entry.device_id))
        .map((entry) => entry.entity_id);
    }
  } else if (source === "label") {
    const labels = toList(config.label);
    if (!labels.length) message = "Pick a label to show.";
    else ids = entitiesWithLabels(hass, labels);
  } else if (source === "area") {
    const areas = toList(config.area);
    if (!areas.length) message = "Pick an area to show.";
    else ids = entitiesInAreas(hass, new Set(areas));
  } else if (source === "floor") {
    const floors = new Set(toList(config.floor));
    if (!floors.size) message = "Pick a floor to show.";
    else {
      const areas = Object.values(hass.areas || {})
        .filter((a) => floors.has(a.floor_id))
        .map((a) => a.area_id);
      ids = entitiesInAreas(hass, new Set(areas));
    }
  } else if (source === "domain") {
    const domains = new Set(toList(config.domain));
    if (!domains.size) message = "Pick an entity type to show.";
    else ids = Object.keys(states).filter((id) => domains.has(domainOf(id)));
  } else {
    message = "Choose where the entities come from.";
  }

  return { ids, message };
}

// Works out how the list is sorted. When nothing is set, a list with more than
// one group (or label, area and so on) picked is kept grouped in the order
// they were picked, and anything else is sorted A to Z.
function sortModeOf(config) {
  if (config.sort) return config.sort;
  const several = sourcesOf(config).some((name) => toList(config[SOURCE_KEYS[name]]).length > 1);
  return several ? "source" : "name";
}

// Works out the members when one or several sources are chosen. With
// several, the default is to keep only the entities every one of them
// gives, so each extra source filters the list down (combine: all). With
// combine: any, the entities from every source are added together.
function resolveMembers(hass, config, deps) {
  const sources = sourcesOf(config);
  if (!sources.length) return { ids: [], message: "Choose where the entities come from.", ranks: null };
  const results = sources.map((source) => resolveSource(hass, config, source, deps));
  const missing = results.find((result) => result.message);
  if (missing) return { ids: [], message: missing.message };

  let ids;
  let message = "";
  if (sources.length > 1 && config.combine !== "any") {
    const others = results.slice(1).map((result) => new Set(result.ids));
    ids = results[0].ids.filter((id) => others.every((set) => set.has(id)));
    if (!ids.length) message = "Nothing is in all of the chosen sources.";
  } else {
    ids = results.flatMap((result) => result.ids);
  }

  // Members a group, scene or zone lists by name are shown even when they
  // are hidden entities, because someone chose them on purpose.
  const explicit = new Set(
    sources.flatMap((source, i) => (["group", "scene", "zone"].includes(source) ? results[i].ids : [])),
  );
  const order = sortModeOf(config) === "source" ? orderRanks(hass, config, sources) : null;
  return {
    ids: filterMembers(hass, config, ids, explicit),
    message,
    ranks: order?.ranks ?? null,
    rankLabels: order?.labels ?? null,
  };
}

// Works out which of the picked values each entity came from, so the list
// can keep each group (or label, area and so on) together, in the order the
// values were picked. It follows the first source that has more than one
// value picked. An entity found under several takes the earliest one.
function orderRanks(hass, config, sources) {
  for (const source of sources) {
    const key = SOURCE_KEYS[source];
    const values = toList(config[key]);
    if (values.length < 2) continue;
    const ranks = new Map();
    values.forEach((value, index) => {
      const part = resolveSource(hass, { ...config, [key]: [value] }, source, null).ids;
      for (const id of part) if (!ranks.has(id)) ranks.set(id, index);
    });
    return { ranks, labels: values.map((value) => valueLabel(hass, source, value)) };
  }
  return null;
}

// Gives a picked group, area, floor, device or similar a readable name, for
// the headings between groups.
function valueLabel(hass, source, value) {
  if (["group", "scene", "zone"].includes(source)) return hass.states[value]?.attributes?.friendly_name || value;
  if (source === "area") return hass.areas?.[value]?.name || value;
  if (source === "floor") return hass.floors?.[value]?.name || value;
  if (source === "device") return hass.devices?.[value]?.name_by_user || hass.devices?.[value]?.name || value;
  return value;
}

// Applies the card's filters that don't depend on state: entities that
// don't exist, hidden or diagnostic ones (except when the group lists them
// itself), excluded ones, and the optional entity type filter.
function filterMembers(hass, config, ids, explicit) {
  const states = hass.states || {};
  const exclude = new Set(toList(config.exclude));
  const onlyDomains = new Set(toList(config.only_domains));
  const overrides = config.overrides || {};
  const seen = new Set();
  const out = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const state = states[id];
    if (!state || exclude.has(id) || overrides[id]?.hide) continue;
    // Entity Extras row entities only appear as separators, and only when a
    // group or scene lists them. Everywhere else they are left out.
    if (state.attributes.ee_type) {
      if (separatorKind(state) && explicit.has(id)) out.push(id);
      continue;
    }
    if (onlyDomains.size && !onlyDomains.has(domainOf(id))) continue;
    if (!explicit.has(id) && !config.include_hidden) {
      const entry = hass.entities?.[id];
      if (entry && (entry.hidden || entry.entity_category)) continue;
    }
    out.push(id);
  }
  return out;
}

// Applies the filters that depend on an entity's current state, which can
// change on every update, so they run separately from the membership work.
function filterByState(hass, config, ids) {
  if (!config.hide_unavailable && !config.only_active) return ids;
  return ids.filter((id) => {
    const state = hass.states[id].state;
    if (config.hide_unavailable && state === "unavailable") return false;
    if (config.only_active && INACTIVE_STATES.has(state)) return false;
    return true;
  });
}

// Returns a text comparer for the language. Building one is slow, so each
// language is only built once.
const collators = new Map();
function getCollator(language) {
  if (!collators.has(language)) {
    collators.set(language, new Intl.Collator(language, { numeric: true, sensitivity: "base" }));
  }
  return collators.get(language);
}

// Puts the members in the order the config asks for. "none" keeps the order
// they were found in, which for a group is the group's own order. "source"
// keeps each picked group, label or area together in the order picked, with
// the entities inside each one sorted by name.
function sortMembers(hass, config, ids, ranks) {
  const mode = sortModeOf(config);
  if (mode === "none") return ids;
  const states = hass.states;
  const collator = getCollator(hass.locale?.language);
  const name = (id) => config.overrides?.[id]?.name || states[id].attributes.friendly_name || id;
  const areaName = (id) => {
    const entry = hass.entities?.[id];
    const area = entry?.area_id || hass.devices?.[entry?.device_id]?.area_id;
    return hass.areas?.[area]?.name || "\uffff";
  };
  const keys = {
    name,
    state: (id) => states[id].state,
    domain: (id) => domainOf(id),
    area: areaName,
  };
  // "By group" keeps each picked value together, in the order picked.
  const position = (id) => (ranks?.get(id) ?? Number.MAX_SAFE_INTEGER);
  const key = keys[mode] || name;
  const sortPart = (part) => {
    const sorted = part.sort((a, b) => (
      (mode === "source" ? position(a) - position(b) : 0)
      || collator.compare(key(a), key(b))
      || collator.compare(name(a), name(b))
    ));
    return config.sort_reverse ? sorted.reverse() : sorted;
  };

  // Separators (dividers, spacers, section headings) are not sorted. They
  // stay where the group put them, and the entities between two of them are
  // sorted among themselves.
  const out = [];
  let part = [];
  for (const id of ids) {
    if (separatorKind(states[id])) {
      out.push(...sortPart(part), id);
      part = [];
    } else {
      part.push(id);
    }
  }
  out.push(...sortPart(part));
  return out;
}

/* ------------------------------------------------------------------ */
/* The card                                                            */
/* ------------------------------------------------------------------ */

const CARD_STYLE = `
  :host { display: block; }
  ha-card { overflow: hidden; }
  .header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 16px 16px 0;
    font-size: var(--ha-card-header-font-size, 20px);
    font-weight: 500;
    color: var(--primary-text-color);
  }
  .body { padding: 12px; }
  .empty { padding: 16px; color: var(--secondary-text-color); }
  .item {
    --item-color: var(--secondary-text-color);
    display: flex;
    align-items: center;
    gap: 12px;
    box-sizing: border-box;
    cursor: pointer;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    color: var(--primary-text-color);
    outline: none;
  }
  .item:focus-visible { box-shadow: 0 0 0 2px var(--primary-color); }
  .icon { color: var(--item-color); --mdc-icon-size: 24px; flex: none; }
  .text { display: flex; min-width: 0; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .value { color: var(--secondary-text-color); font-size: 0.9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item.hide-name .name, .item.hide-value .value { display: none; }

  .layout-list .body { padding: 4px 0; }
  .layout-list.rows .body { padding: 4px 16px 12px; }
  .row { margin: 8px 0; }
  .layout-list .item { padding: 8px 16px; }
  .separator.divider { height: 1px; margin: 8px 0; background: var(--divider-color); }
  .separator.spacer { height: 16px; }
  .separator.section { padding: 12px 0 4px; font-weight: 500; color: var(--primary-text-color); }
  .layout-list .separator { margin-left: 16px; margin-right: 16px; }
  .layout-list.rows .separator { margin-left: 0; margin-right: 0; }
  .layout-buttons .separator, .layout-tiles .separator { grid-column: 1 / -1; }
  .layout-chips .separator { flex-basis: 100%; }
  .control { flex: none; display: flex; align-items: center; }
  .control.disabled { opacity: 0.5; pointer-events: none; }
  .item.has-control .value { display: none; }
  .switch {
    position: relative;
    width: 36px;
    height: 14px;
    border-radius: 7px;
    background: var(--switch-unchecked-track-color, var(--disabled-color));
    opacity: 0.6;
    transition: background 0.15s, opacity 0.15s;
  }
  .switch.on { background: var(--switch-checked-track-color, var(--primary-color)); opacity: 0.6; }
  .thumb {
    position: absolute;
    top: -3px;
    left: -2px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--switch-unchecked-color, var(--ha-color-neutral-60, #bdbdbd));
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
    transition: transform 0.15s, background 0.15s;
  }
  .switch.on .thumb { transform: translateX(20px); background: var(--switch-checked-color, var(--primary-color)); }
  .run {
    border: none;
    background: none;
    cursor: pointer;
    padding: 6px 4px;
    font: inherit;
    font-weight: 500;
    color: var(--primary-color);
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .layout-list .item:hover { background: var(--secondary-background-color); }
  .layout-list .text { flex: 1; justify-content: space-between; align-items: center; gap: 12px; }

  .layout-buttons .body, .layout-tiles .body {
    display: grid;
    gap: 8px;
    grid-template-columns: repeat(var(--columns, auto-fill), minmax(var(--min-width, 96px), 1fr));
  }
  .layout-tiles .body { --min-width: 160px; }
  .layout-buttons .item, .layout-tiles .item {
    background: var(--secondary-background-color);
    border-radius: var(--ha-card-border-radius, 12px);
    padding: 12px;
  }
  .layout-buttons .item.active, .layout-tiles .item.active {
    background: color-mix(in srgb, var(--item-color) 20%, var(--secondary-background-color));
  }
  .layout-buttons .item { flex-direction: column; justify-content: center; text-align: center; gap: 6px; }
  .layout-buttons .icon { --mdc-icon-size: 28px; }
  .layout-buttons .text { flex-direction: column; max-width: 100%; }
  .layout-tiles .text { flex-direction: column; flex: 1; }

  .layout-chips .body { display: flex; flex-wrap: wrap; gap: 8px; }
  .layout-chips .item {
    background: var(--secondary-background-color);
    border-radius: 18px;
    padding: 6px 12px 6px 10px;
    gap: 6px;
  }
  .layout-chips .item.active { background: color-mix(in srgb, var(--item-color) 20%, var(--secondary-background-color)); }
  .layout-chips .icon { --mdc-icon-size: 20px; }
  .layout-chips .text { gap: 6px; align-items: baseline; }
`;

class DynamicGroupEntitiesCard extends HTMLElement {
  // Sets up the empty card shell and the store of item elements.
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._items = new Map();
    this._configVersion = 0;
  }

  // Returns the config a new card starts with: the people at home, which
  // every system has and which is small enough to read at a glance.
  static getStubConfig(hass) {
    return hass?.states?.["zone.home"]
      ? { source: "zone", zone: "zone.home", icon: "mdi:account-multiple", layout: "list" }
      : { source: "domain", domain: "person", icon: "mdi:account-multiple", layout: "list" };
  }

  // Gives Home Assistant the editor to show for this card.
  static getConfigElement() {
    return document.createElement(`${CARD_TYPE}-editor`);
  }

  // Takes a new config, builds the card shell for its layout and draws it.
  // It never throws on a half-finished config, so the editor can build one
  // up step by step.
  setConfig(config) {
    this._config = { layout: "list", ...config };
    this._configVersion++;
    const layout = ["list", "buttons", "tiles", "chips"].includes(this._config.layout)
      ? this._config.layout
      : "list";
    this.shadowRoot.innerHTML = `
      <style>${CARD_STYLE}</style>
      <ha-card class="layout-${layout}">
        <div class="header" hidden><ha-icon hidden></ha-icon><span></span></div>
        <div class="body"></div>
        <div class="empty" hidden></div>
      </ha-card>`;
    this._card = this.shadowRoot.querySelector("ha-card");
    this._header = this.shadowRoot.querySelector(".header");
    this._headerIcon = this._header.querySelector("ha-icon");
    this._headerText = this._header.querySelector("span");
    this._body = this.shadowRoot.querySelector(".body");
    this._empty = this.shadowRoot.querySelector(".empty");
    const columns = Number(this._config.columns);
    if (columns > 0) this._body.style.setProperty("--columns", String(columns));
    this._items.clear();
    this._mode = null;
    this._cache = null;
    this._sortSignature = null;
    this._render();
  }

  // Receives fresh data from Home Assistant, which happens on every state
  // change, and redraws only what changed.
  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  // Tells Home Assistant roughly how tall the card is, for layout.
  getCardSize() {
    const count = this._items.size || 1;
    return this._config?.layout === "list" ? count + 1 : Math.ceil(count / 3) + 1;
  }

  // Works out the title: the one in the config, or the name of the chosen
  // group, area or floor.
  _title() {
    const config = this._config;
    if (config.title) return config.title;
    if (config.title === false || config.title === "") return "";
    if (sourcesOf(config).length !== 1) return "";
    const source = sourceOf(config);
    const first = toList(config[SOURCE_KEYS[source]])[0];
    if (!first) return "";
    const hass = this._hass;
    if (["group", "scene", "zone"].includes(source)) return hass.states[first]?.attributes?.friendly_name || "";
    if (source === "area") return hass.areas?.[first]?.name || "";
    if (source === "floor") return hass.floors?.[first]?.name || "";
    if (source === "device") return hass.devices?.[first]?.name_by_user || hass.devices?.[first]?.name || "";
    return "";
  }

  // Finds the members to show, reusing the last answer when nothing it
  // depends on has changed. Home Assistant sends an update for every state
  // change anywhere, so without this a large group would be worked out
  // again hundreds of times a minute.
  _members() {
    const hass = this._hass;
    const config = this._config;
    const count = Object.keys(hass.states).length;
    const last = this._cache;
    const fresh = last
      && last.version === this._configVersion
      && last.entities === hass.entities
      && last.devices === hass.devices
      && last.areas === hass.areas
      && last.count === count
      && last.deps.every(([id, obj]) => hass.states[id] === obj);
    if (!fresh) {
      const deps = [];
      const { ids, message, ranks, rankLabels } = resolveMembers(hass, config, deps);
      this._cache = {
        version: this._configVersion,
        entities: hass.entities,
        devices: hass.devices,
        areas: hass.areas,
        count,
        deps,
        ids,
        message,
        ranks,
        rankLabels,
        id: (this._cacheId = (this._cacheId || 0) + 1),
      };
    }
    const { ids: base, message } = this._cache;
    const ids = filterByState(hass, config, base);

    // Sorting is the slow part, so the order is only worked out again when
    // the list changes. Sorting by state has to follow every change.
    const mode = sortModeOf(config);
    const signature = `${mode}|${config.between_groups}|${this._cache.id}|${ids.join(",")}`;
    if (mode === "state" || signature !== this._sortSignature) {
      this._sortSignature = signature;
      let sorted = sortMembers(hass, config, ids, this._cache.ranks);
      const limit = Number(config.limit);
      if (limit > 0) sorted = sorted.slice(0, limit);
      this._sorted = this._withGroupSeparators(sorted);
    }
    return { ids: this._sorted, message };
  }

  // Puts a divider or a heading with the group's name between the groups,
  // when the list is kept in groups and the config asks for it. The
  // separators get made-up ids that start with ~sep, so they can be told
  // apart from entities.
  _withGroupSeparators(ids) {
    const config = this._config;
    const { ranks, rankLabels } = this._cache;
    this._synthetic = new Map();
    const style = config.between_groups;
    if (!style || sortModeOf(config) !== "source" || !ranks) return ids;

    const out = [];
    let previous = null;
    for (const id of ids) {
      const rank = ranks.get(id) ?? -1;
      if (rank !== previous) {
        const sepId = `~sep:${style}:${out.length}`;
        if (style === "heading" && rank >= 0) {
          this._synthetic.set(sepId, { kind: "section", text: rankLabels?.[rank] || "" });
          out.push(sepId);
        } else if (style === "divider" && previous !== null) {
          this._synthetic.set(sepId, { kind: "divider", text: "" });
          out.push(sepId);
        }
        previous = rank;
      }
      out.push(id);
    }
    return out;
  }

  // Redraws the card: finds the current members, then adds, updates, removes
  // and reorders item elements so unchanged ones are left alone. Big lists
  // are drawn in batches so the dashboard doesn't freeze while they appear.
  _render() {
    if (!this._hass || !this._config || !this._body) return;
    const hass = this._hass;

    // The list layout uses Home Assistant's own rows, so wait until its
    // card helpers are loaded, then pick rows or our own items.
    if (this._config.layout === "list" && this._helpers === undefined) {
      this._loadHelpers();
      return;
    }
    const mode = this._wantRows() ? "rows" : "own";
    if (mode !== this._mode) {
      this._mode = mode;
      this._items.clear();
      this._body.textContent = "";
      this._card.classList.toggle("rows", mode === "rows");
    }
    const { ids, message } = this._members();

    const title = this._title();
    const icon = this._config.icon;
    this._headerText.textContent = title;
    this._headerIcon.hidden = !icon;
    if (icon) this._headerIcon.icon = icon;
    this._header.hidden = !title && !icon;

    const text = message || (ids.length ? "" : this._config.empty_text || "Nothing to show.");
    this._empty.textContent = text;
    this._empty.hidden = !text;
    this._body.hidden = !ids.length;

    const wanted = new Set(ids);
    for (const [id, el] of this._items) {
      if (!wanted.has(id)) {
        el.remove();
        this._items.delete(id);
      }
    }
    let previous = null;
    let created = 0;
    let more = false;
    for (const id of ids) {
      let el = this._items.get(id);
      if (!el) {
        if (created >= BATCH_SIZE) {
          more = true;
          break;
        }
        el = this._createItem(id);
        this._items.set(id, el);
        created++;
      }
      this._updateItem(el, id);
      const expected = previous ? previous.nextSibling : this._body.firstChild;
      if (el !== expected) this._body.insertBefore(el, expected);
      previous = el;
    }
    if (more && !this._frame) {
      this._frame = requestAnimationFrame(() => {
        this._frame = null;
        this._render();
      });
    }
  }

  // Loads Home Assistant's card helpers, which can build the same rows the
  // Entities card uses. If they aren't available the card falls back to its
  // own rows.
  _loadHelpers() {
    if (this._helpersLoading) return;
    this._helpersLoading = true;
    const load = window.loadCardHelpers ? window.loadCardHelpers() : Promise.reject(new Error("none"));
    load
      .then((helpers) => {
        this._helpers = helpers;
      })
      .catch(() => {
        this._helpers = null;
      })
      .then(() => this._render());
  }

  // True when the list should be built from Home Assistant's own rows. Those
  // rows decide the right control for each entity themselves, so they are
  // used unless something asks for a look they can't give.
  _wantRows() {
    const config = this._config;
    return config.layout === "list"
      && !!this._helpers
      && config.show_controls !== false
      && config.show_name !== false
      && config.show_state !== false;
  }

  // Builds the row for an entity from Home Assistant's own row builder, so
  // the control on the right is whatever Home Assistant gives that kind of
  // entity: a switch, Run, Activate, Press, Lock and so on.
  _updateRow(el, id) {
    const hass = this._hass;
    const config = this._config;
    const stateObj = hass.states[id];
    if (el._stateObj === stateObj && el._version === this._configVersion) return;
    el._version = this._configVersion;
    const override = config.overrides?.[id] || {};
    const rowConfig = this._rowConfig(id, stateObj, override);
    const signature = JSON.stringify(rowConfig);

    if (signature !== el._signature) {
      el._signature = signature;
      try {
        const row = this._helpers.createRowElement(rowConfig);
        el._row?.remove();
        el._row = row;
        el.appendChild(row);
      } catch (err) {
        console.warn("dynamic-group-entities: could not build a row", err);
        this._helpers = null;
        this._render();
        return;
      }
    }
    el._stateObj = stateObj;
    el._row.hass = hass;

    // Colours are passed through the theme variables Home Assistant's rows
    // read for their icons.
    const on = cssColour(override.color || config.color);
    const off = cssColour(override.off_color || config.off_color);
    for (const name of ["--paper-item-icon-active-color", "--state-icon-active-color"]) {
      if (on) el.style.setProperty(name, on);
      else el.style.removeProperty(name);
    }
    for (const name of ["--paper-item-icon-color", "--state-icon-color"]) {
      if (off) el.style.setProperty(name, off);
      else el.style.removeProperty(name);
    }
  }

  // Works out the config for one Home Assistant row. A chosen attribute
  // swaps in the attribute row, which shows that attribute where the state
  // would be. Actions are only passed on when set, so Home Assistant's own
  // defaults apply otherwise.
  _rowConfig(id, stateObj, override) {
    const config = this._config;
    const attribute = override.attribute || config.attribute;
    const row = attribute && attribute !== "state" && attribute in stateObj.attributes
      ? { type: "attribute", entity: id, attribute }
      : { entity: id };
    if (override.state_only) {
      row.type = "simple-entity";
      delete row.attribute;
    }
    if (override.name) row.name = override.name;
    if (override.icon) row.icon = override.icon;
    const tap = override.tap_action || config.tap_action;
    const hold = override.hold_action || config.hold_action;
    if (tap) row.tap_action = tap;
    if (hold) row.hold_action = hold;
    // Icons take their colour from the entity state, like the Entities
    // card with "Colour icon based on state" on. This is on unless turned off.
    if (config.state_color !== false) row.state_color = true;
    return row;
  }

  // Builds the element for one member, with its tap and hold handling.
  _createItem(id) {
    const kind = this._synthetic?.get(id)?.kind || separatorKind(this._hass.states[id]);
    if (kind) {
      const separator = document.createElement("div");
      separator.className = `separator ${kind}`;
      separator._separator = kind;
      return separator;
    }
    if (this._mode === "rows") {
      const wrapper = document.createElement("div");
      wrapper.className = "row";
      return wrapper;
    }
    const el = document.createElement("div");
    el.className = "item";
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.innerHTML = `
      <ha-state-icon class="icon"></ha-state-icon>
      <div class="text"><span class="name"></span><span class="value"></span></div>
      <div class="control"></div>`;
    el._control = el.querySelector(".control");
    el._icon = el.querySelector(".icon");
    el._name = el.querySelector(".name");
    el._value = el.querySelector(".value");

    el._control.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    el._control.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (el._controlKind) this._toggle(id, domainOf(id));
    });
    el.addEventListener("pointerdown", () => {
      el._held = false;
      clearTimeout(el._timer);
      el._timer = setTimeout(() => {
        el._held = true;
        this._act(id, "hold");
      }, HOLD_MS);
    });
    for (const type of ["pointerup", "pointerleave", "pointercancel"]) {
      el.addEventListener(type, () => clearTimeout(el._timer));
    }
    el.addEventListener("click", () => {
      if (el._held) {
        el._held = false;
        return;
      }
      this._act(id, "tap");
    });
    el.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        this._act(id, "tap");
      }
    });
    el.addEventListener("contextmenu", (ev) => ev.preventDefault());
    return el;
  }

  // Fills in a divider, spacer or section heading. A section shows the name
  // set for it, or the entity's own name.
  _updateSeparator(el, id) {
    const made = this._synthetic?.get(id);
    if (made) {
      el.textContent = made.text;
      return;
    }
    if (el._separator !== "section") return;
    const override = this._config.overrides?.[id] || {};
    el.textContent = override.name || this._hass.states[id].attributes.friendly_name || "";
  }

  // Fills one item in from the entity's state and the config. Skipped when
  // neither the state nor the config has changed since the last draw.
  _updateItem(el, id) {
    if (el._separator) {
      this._updateSeparator(el, id);
      return;
    }
    if (this._mode === "rows") {
      this._updateRow(el, id);
      return;
    }
    const hass = this._hass;
    const config = this._config;
    const stateObj = hass.states[id];
    const override = config.overrides?.[id] || {};
    if (el._stateObj === stateObj && el._version === this._configVersion) return;
    el._stateObj = stateObj;
    el._version = this._configVersion;

    const unavailable = stateObj.state === "unavailable";
    const active = !unavailable && !INACTIVE_STATES.has(stateObj.state);
    el.classList.toggle("active", active);
    el.classList.toggle("hide-name", config.show_name === false);

    el._icon.hass = hass;
    el._icon.stateObj = stateObj;
    el._icon.icon = override.icon || undefined;
    el.style.setProperty("--item-color", this._colour(stateObj, override, active, unavailable));

    el._name.textContent = override.name || stateObj.attributes.friendly_name || id;

    const value = config.show_state === false ? "" : this._value(stateObj, override);
    el._value.textContent = value;
    el.classList.toggle("hide-value", !value);
    this._updateControl(el, stateObj, unavailable, override);
  }

  // Adds the control on the right of a list row, as Home Assistant's own
  // entities card does: a switch for things that switch (lights,
  // automations), a Run, Activate or Press button for scripts, scenes and
  // buttons, and Lock or Unlock for locks. Other entities show their state.
  _updateControl(el, stateObj, unavailable, override) {
    const hass = this._hass;
    const domain = domainOf(stateObj.entity_id);
    let kind = "";
    if (this._config.layout === "list" && this._config.show_controls !== false && !override.state_only) {
      if (TOGGLE_DOMAINS.has(domain)) kind = "toggle";
      else if (RUN_BUTTONS[domain]) kind = "run";
      else if (domain === "lock") kind = "lock";
    }
    if (kind !== el._controlKind) {
      el._controlKind = kind;
      el._control.innerHTML = kind === "toggle"
        ? '<div class="switch"><div class="thumb"></div></div>'
        : kind ? '<button class="run" type="button"></button>' : "";
    }
    el.classList.toggle("has-control", !!kind);
    el._control.classList.toggle("disabled", unavailable);
    if (kind === "toggle") {
      el._control.firstChild.classList.toggle("on", stateObj.state === "on");
    } else if (kind === "run") {
      const [key, fallback] = RUN_BUTTONS[domain];
      el._control.firstChild.textContent = hass.localize?.(key) || fallback;
    } else if (kind === "lock") {
      const locked = stateObj.state === "locked";
      el._control.firstChild.textContent = hass.localize?.(`ui.card.lock.${locked ? "unlock" : "lock"}`)
        || (locked ? "Unlock" : "Lock");
    }
  }

  // Chooses the icon colour: a colour set on the entity wins, then one set
  // on the card, then a light's own colour, then the theme's state colours.
  _colour(stateObj, override, active, unavailable) {
    const config = this._config;
    const domain = domainOf(stateObj.entity_id);
    if (unavailable) return "var(--state-unavailable-color, var(--disabled-color))";
    if (!active) {
      return cssColour(override.off_color || config.off_color)
        || "var(--state-inactive-color, var(--secondary-text-color))";
    }
    const chosen = cssColour(override.color || config.color);
    if (chosen) return chosen;
    const rgb = stateObj.attributes.rgb_color;
    if (domain === "light" && Array.isArray(rgb) && config.light_colours !== false) {
      return `rgb(${rgb.join(",")})`;
    }
    if (COLOURED_DOMAINS.has(domain)) {
      return `var(--state-${domain}-active-color, var(--state-active-color, var(--primary-color)))`;
    }
    return "var(--secondary-text-color)";
  }

  // Works out the second line of text: the chosen attribute when the entity
  // has it, otherwise the state, both formatted the way Home Assistant does.
  _value(stateObj, override) {
    const hass = this._hass;
    const attribute = override.attribute || this._config.attribute;
    if (attribute && attribute !== "state" && attribute in stateObj.attributes) {
      if (hass.formatEntityAttributeValue) {
        return String(hass.formatEntityAttributeValue(stateObj, attribute) ?? "");
      }
      const raw = stateObj.attributes[attribute];
      return typeof raw === "object" ? JSON.stringify(raw) : String(raw);
    }
    if (hass.formatEntityState) return hass.formatEntityState(stateObj);
    return stateObj.state;
  }

  // Runs the tap or hold action for a member. The default tap switches
  // things that switch, and opens the details dialog for everything else.
  _act(id, kind) {
    const hass = this._hass;
    const override = this._config.overrides?.[id] || {};
    const action = override[`${kind}_action`] || this._config[`${kind}_action`]
      || { action: kind === "tap" && !this._items.get(id)?._controlKind ? "toggle" : "more-info" };
    const domain = domainOf(id);

    switch (action.action) {
      case "none":
        return;
      case "toggle":
        if (!this._toggle(id, domain)) fire(this, "hass-more-info", { entityId: id });
        return;
      case "navigate":
        if (action.navigation_path) {
          history.pushState(null, "", action.navigation_path);
          fire(window, "location-changed", { replace: false });
        }
        return;
      case "url":
        if (action.url_path) window.open(action.url_path, action.new_tab === false ? "_self" : "_blank");
        return;
      case "perform-action":
      case "call-service": {
        const [serviceDomain, service] = (action.perform_action || action.service || "").split(".");
        if (!service) return;
        const target = action.target || (action.service_data?.entity_id ? undefined : { entity_id: id });
        hass.callService(serviceDomain, service, action.data || action.service_data || {}, target);
        return;
      }
      default:
        fire(this, "hass-more-info", { entityId: id });
    }
  }

  // Switches an entity the way its type expects. Returns false for types
  // that have nothing to switch, so the caller can open the dialog instead.
  _toggle(id, domain) {
    const hass = this._hass;
    const state = hass.states[id].state;
    const entity = { entity_id: id };
    if (domain === "lock") {
      hass.callService("lock", state === "locked" ? "unlock" : "lock", {}, entity);
    } else if (domain === "button" || domain === "input_button") {
      hass.callService(domain, "press", {}, entity);
    } else if (domain === "scene" || domain === "script") {
      hass.callService(domain, "turn_on", {}, entity);
    } else if (domain === "cover") {
      hass.callService("cover", "toggle", {}, entity);
    } else if (TOGGLE_DOMAINS.has(domain)) {
      hass.callService("homeassistant", "toggle", {}, entity);
    } else {
      return false;
    }
    return true;
  }
}

/* ------------------------------------------------------------------ */
/* The card editor                                                     */
/* ------------------------------------------------------------------ */

const EDITOR_STYLE = `
  :host { display: block; }
  .section { margin-top: 20px; }
  .section h3 { margin: 0 0 4px; font-size: 16px; font-weight: 500; color: var(--primary-text-color); }
  .hint { margin: 0 0 12px; color: var(--secondary-text-color); font-size: 13px; line-height: 1.4; }
  .hint a { color: var(--primary-color); }
  details.panel {
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-card-border-radius, 12px);
    margin-bottom: 8px;
    padding: 0 12px;
  }
  details.panel summary {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 12px 0;
    cursor: pointer;
    list-style: none;
    font-weight: 500;
    color: var(--primary-text-color);
  }
  details.panel summary::-webkit-details-marker { display: none; }
  details.panel summary::after {
    content: "";
    flex: none;
    width: 7px;
    height: 7px;
    margin: 0 4px 3px 12px;
    border-right: 2px solid var(--secondary-text-color);
    border-bottom: 2px solid var(--secondary-text-color);
    transform: rotate(45deg);
    transition: transform 0.15s;
  }
  details.panel[open] summary::after { transform: rotate(-135deg); margin-bottom: -3px; }
  .pad { padding: 8px 0 0; }
`;

const FIELD_LABELS = {
  source: "Show entities from",
  combine: "When you pick more than one",
  entity: "Group",
  scene: "Scene",
  zone: "Zone",
  device: "Device",
  label: "Label",
  area: "Area",
  floor: "Floor",
  domain: "Entity type",
  title: "Title",
  icon: "Icon",
  layout: "Layout",
  columns: "Columns",
  sort: "Sort by",
  sort_reverse: "Reverse the order",
  between_groups: "Between each group",
  show_name: "Show names",
  show_state: "Show the state",
  show_controls: "Show switches and buttons",
  attribute: "Show an attribute instead of the state",
  limit: "Most entities to show",
  only_domains: "Only these entity types",
  exclude: "Leave out these entities",
  only_active: "Only entities that are on or active",
  hide_unavailable: "Hide unavailable entities",
  include_hidden: "Include hidden and diagnostic entities",
  state_color: "Colour icons by state",
  color: "Colour when on",
  off_color: "Colour when off",
  tap_action: "Tap action",
  hold_action: "Hold action",
  name: "Name",
  icon: "Icon",
  hide: "Leave this entity out",
  state_only: "Show the state instead of the control",
};

// One or two plain sentences under each field, shown in the editor.
const FIELD_HELP = {
  title: "The heading at the top of the card. Leave it empty to use the name of the group, area or floor you picked.",
  icon: "A small icon shown beside the heading, like mdi:lightbulb-group.",
  layout: "List shows one entity per row. Buttons and tiles show a grid. Chips show small rounded labels that wrap along the row.",
  columns: "How many entities sit side by side. Leave empty and the card fits as many as it has room for.",
  sort: "The order the entities appear in. If you pick more than one group (or label, area and so on), \"By ...\" keeps each one's entities together. Drag the handle beside each pick above to choose which comes first.",
  between_groups: "Adds a divider line, or a heading with the name, where one group ends and the next begins. Only available when sorted by group in the order picked, since that is where the breaks are.",
  show_name: "Turn off to show only the icons.",
  show_state: "The state is the entity's current value, like On, Off, or 21.5 \u00b0C.",
  show_controls: "In the list layout, uses Home Assistant's own rows, so each entity gets the control Home Assistant gives it: a switch, Run, Activate, Press or Lock.",
  attribute: "Some entities carry extra details, like brightness on a light or battery level on a sensor. Pick one to show it in place of the state. Entities that don't have it still show their state.",
  limit: "Stops the list after this many entities. Leave empty to show them all.",
  only_domains: "Keep only these kinds of entity and hide the rest. Example: pick light to hide the switches in a mixed group.",
  exclude: "Entities that should never appear, even if they join the group later.",
  only_active: "Hide anything that is off, closed or idle. An entity comes back as soon as it turns on.",
  hide_unavailable: "Hide entities Home Assistant can't reach right now.",
  include_hidden: "Hidden entities and technical ones (diagnostic or configuration) are skipped unless you turn this on.",
  state_color: "Colours each icon by what the entity is doing: yellow for a light that is on, and so on, as in Home Assistant's own cards. On by default.",
  color: "Icon colour for entities that are on. If you leave this empty, lights use their own colour and everything else uses your theme.",
  off_color: "Icon colour for entities that are off.",
  tap_action: "What happens when you tap an entity. Leave empty to use Home Assistant's own default for each kind of entity.",
  hold_action: "What happens when you press and hold. Leave empty to use Home Assistant's own default, which is usually the details.",
};

// What to call one picked value, for the "By ..." sort choice.
const SOURCE_NOUNS = {
  group: "group",
  scene: "scene",
  zone: "zone",
  device: "device",
  label: "label",
  area: "area",
  floor: "floor",
  domain: "entity type",
};

// Help for the "When you pick more than one" choice.
const COMBINE_HELP = "Example: the floor Upstairs and the entity type light. \"Filtered\" shows only the lights that are upstairs, so each extra choice works as a filter. \"Cumulative\" shows everything upstairs plus every light in the house.";

// What each choice under "Show entities from" means, with an example.
const SOURCE_HELP = {
  group: "Everything inside a group. This covers groups you made under Settings > Devices & services > Helpers > Group (such as a light group) and groups from your configuration files. Example: pick Downstairs lights to list every light in it.",
  scene: "The entities a scene controls. Example: pick Movie night to list the lights and blinds it sets.",
  zone: "The people who are in a zone right now. Example: pick Home to list who is home. The list changes as people come and go.",
  device: "Everything one device provides. Example: a smart plug gives you its switch, power and energy sensors.",
  label: "Everything marked with a label. Add labels under Settings > Areas, labels & zones. It can be on the entity, its device or its area. Example: a label called Battery powered.",
  area: "Everything in a room or area. An entity with no area of its own counts as being in its device's area.",
  floor: "Everything in all the areas on one floor.",
  domain: "Every entity of one kind, such as every light or every door sensor. Type your own if it isn't in the list.",
};

// Help under the settings for a single entity.
const ENTITY_HELP = {
  name: "Shown instead of the entity's own name.",
  icon: "Shown instead of the entity's own icon.",
  color: "Icon colour when on. Leave empty to use the card's colour.",
  off_color: "Icon colour when off.",
  attribute: "Show this attribute instead of the state, just for this entity.",
  tap_action: "Leave empty to use the card's tap action, or Home Assistant's default.",
  hold_action: "Leave empty to use the card's hold action, or Home Assistant's default.",
  state_only: "In the list, shows the state as plain text instead of the switch or button Home Assistant gives this entity.",
  hide: "Takes this entity out of the card. It stays in this list so you can bring it back.",
};

const COMMON_DOMAINS = [
  "light", "switch", "sensor", "binary_sensor", "cover", "climate", "fan",
  "lock", "media_player", "input_boolean", "automation", "scene", "script",
  "person", "device_tracker", "camera", "vacuum", "humidifier",
];

class DynamicGroupEntitiesEditor extends HTMLElement {
  // Sets up the editor shell: a short intro, the main form, then the
  // per-entity section.
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._panels = new Map();
    this.shadowRoot.innerHTML = `
      <style>${EDITOR_STYLE}</style>
      <p class="hint"><b>What this card does.</b> It shows all the entities in a
        group, area, label or similar, and keeps the list up to date by itself.
        Say you put out Christmas lights: add each new
        plug to a group once, and the card shows it from then on. Or label a new
        battery sensor, and it joins the battery list. You never edit the card.</p>
      <p class="hint"><b>To set it up:</b> choose where the entities come from,
        then pick which one. Everything below that is optional.
        <a href="https://github.com/MithUK1/dynamic-group-entities#readme"
          target="_blank" rel="noopener">Full guide</a></p>
      <ha-form></ha-form>
      <div class="section">
        <h3>Each entity</h3>
        <p class="hint">These are the entities the card is showing right now.
          Open one to give it its own name, icon, colours or attribute, or to
          take it out. The list updates when the group does.</p>
        <div class="list"></div>
      </div>`;
    this._form = this.shadowRoot.querySelector("ha-form");
    this._list = this.shadowRoot.querySelector(".list");
    this._form.computeLabel = (item) => FIELD_LABELS[item.name] || item.title || item.name;
    this._form.computeHelper = (item) => {
      if (item.name === "source") {
        return "Pick one, or several to combine them. Each one you pick adds a box below to choose from.";
      }
      if (item.name === "combine") return COMBINE_HELP;
      const type = Object.keys(SOURCE_KEYS).find((name) => SOURCE_KEYS[name] === item.name);
      return (type && SOURCE_HELP[type]) || FIELD_HELP[item.name] || "";
    };
    this._form.addEventListener("value-changed", (ev) => {
      ev.stopPropagation();
      this._mainChanged(ev.detail.value);
    });
  }

  // Receives the config from Home Assistant and refreshes the forms.
  setConfig(config) {
    this._config = config;
    this._refresh();
  }

  // Receives Home Assistant data, which also keeps the entity list live.
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    this._form.hass = hass;
    if (first) {
      this._refresh();
      return;
    }
    // Home Assistant sends data on every change anywhere. The editor only
    // needs to catch up now and then, not on every one.
    if (!this._pending) {
      this._pending = setTimeout(() => {
        this._pending = null;
        this._refresh();
      }, 1000);
    }
  }

  // Lists the entities that hold other entities, such as groups, so the
  // group picker can offer only those.
  _groupCandidates() {
    const states = this._hass.states;
    return Object.keys(states).filter(
      (id) => domainOf(id) !== "scene" && Array.isArray(states[id].attributes.entity_id),
    );
  }

  // Brings the main form and the entity list up to date. The form's fields
  // depend on each other, so its layout is rebuilt whenever one of the
  // settings it depends on changes.
  _refresh() {
    if (!this._config || !this._hass) return;
    const plain = { ...this._config, overrides: {} };
    const { ids, ranks } = resolveMembers(this._hass, plain);
    const sorted = sortMembers(this._hass, plain, ids, ranks).filter(
      (id) => !["divider", "spacer"].includes(separatorKind(this._hass.states[id])),
    );
    const groups = this._groupCandidates();
    const config = this._config;
    const schemaKey = [
      sourcesOf(config).join("+"), config.layout, sortModeOf(config), config.show_state,
      sourcesOf(config).map((name) => toList(config[SOURCE_KEYS[name]]).length > 1 ? 1 : 0).join(""),
      sorted[0], groups.join(","),
    ].join("|");
    if (schemaKey !== this._schemaKey) {
      this._schemaKey = schemaKey;
      this._form.schema = this._schema(sorted[0], groups);
    }
    this._form.data = {
      ...config,
      source: sourcesOf(config),
      state_color: config.state_color !== false,
      sort: sortModeOf(config),
      ...(sourcesOf(config).length > 1 ? { combine: config.combine || "all" } : {}),
    };
    this._renderPanels(sorted);
  }

  // Builds the main form. The picker under "Show entities from" changes with
  // the choice, and the options below only appear when they make sense for
  // the layout and sort chosen.
  _schema(firstEntity, groups) {
    const config = this._config;
    const sources = sourcesOf(config);
    const pickers = {
      group: {
        name: "entity",
        selector: { entity: { multiple: true, reorder: true, ...(groups.length ? { include_entities: groups } : {}) } },
      },
      scene: { name: "scene", selector: { entity: { domain: "scene", multiple: true, reorder: true } } },
      zone: { name: "zone", selector: { entity: { domain: "zone", multiple: true, reorder: true } } },
      device: { name: "device", selector: { device: { multiple: true, reorder: true } } },
      label: { name: "label", selector: { label: { multiple: true, reorder: true } } },
      area: { name: "area", selector: { area: { multiple: true, reorder: true } } },
      floor: { name: "floor", selector: { floor: { multiple: true, reorder: true } } },
      domain: {
        name: "domain",
        selector: { select: { multiple: true, reorder: true, custom_value: true, options: COMMON_DOMAINS } },
      },
    };
    const sourceFields = Object.keys(SOURCE_KEYS).filter((name) => sources.includes(name)).map((name) => pickers[name]);
    const source = sources[0];
    const attribute = firstEntity
      ? { name: "attribute", selector: { attribute: { entity_id: firstEntity } } }
      : { name: "attribute", selector: { text: {} } };
    const option = (value, label) => ({ value, label });
    // Sources with more than one value picked, such as two groups, can be
    // kept together in the order they were picked.
    const multiPicked = sources.filter((name) => toList(config[SOURCE_KEYS[name]]).length > 1);
    const sourceNoun = multiPicked.length === 1 ? SOURCE_NOUNS[multiPicked[0]] : "each choice";
    const grid = ["buttons", "tiles"].includes(config.layout);

    return [
      {
        name: "source",
        required: true,
        selector: {
          select: {
            mode: "list",
            multiple: true,
            options: [
              option("group", "Group"),
              option("scene", "Scene"),
              option("zone", "Zone (the people in it)"),
              option("device", "Device"),
              option("label", "Label"),
              option("area", "Area"),
              option("floor", "Floor"),
              option("domain", "Entity type (light, switch, sensor, automation, script, etc)"),
            ],
          },
        },
      },
      ...sourceFields,
      ...(sources.length > 1
        ? [{
          name: "combine",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                option("all", "Filtered: only what is in all of them"),
                option("any", "Cumulative: everything in any of them"),
              ],
            },
          },
        }]
        : []),
      { name: "title", selector: { text: {} } },
      { name: "icon", selector: { icon: {} } },
      {
        name: "layout",
        selector: {
          select: {
            mode: "dropdown",
            options: [option("list", "List"), option("buttons", "Buttons"), option("tiles", "Tiles"), option("chips", "Chips")],
          },
        },
      },
      {
        type: "expandable",
        name: "",
        title: "How it looks",
        schema: [
          ...(grid ? [{ name: "columns", selector: { number: { min: 1, max: 12, mode: "box" } } }] : []),
          {
            name: "sort",
            selector: {
              select: {
                mode: "dropdown",
                options: [
                  option("name", "Alphabetical (A to Z)"),
                  ...(multiPicked.length || sortModeOf(config) === "source"
                    ? [option("source", `By ${sourceNoun}, in the order you picked them, then A to Z`)]
                    : []),
                  option("state", "State"),
                  option("area", "Area"),
                  option("domain", "Entity type"),
                  option("none", source === "group" ? "The group's own order" : "The order they are found in"),
                ],
              },
            },
          },
          ...(sortModeOf(config) === "none" ? [] : [{ name: "sort_reverse", selector: { boolean: {} } }]),
          ...(sortModeOf(config) === "source"
            ? [{
                name: "between_groups",
                selector: {
                  select: {
                    mode: "dropdown",
                    options: [
                      option("", "Nothing"),
                      option("divider", "A divider line"),
                      option("heading", `A heading with the ${sourceNoun}'s name`),
                    ],
                  },
                },
              }]
            : []),
          { name: "show_name", selector: { boolean: {} } },
          { name: "show_state", selector: { boolean: {} } },
          ...(config.layout === "list" || !config.layout ? [{ name: "show_controls", selector: { boolean: {} } }] : []),
          ...(config.show_state === false ? [] : [attribute]),
          { name: "limit", selector: { number: { min: 1, max: 500, mode: "box" } } },
        ],
      },
      {
        type: "expandable",
        name: "",
        title: "Choose which entities",
        schema: [
          { name: "only_domains", selector: { select: { multiple: true, custom_value: true, options: COMMON_DOMAINS } } },
          { name: "exclude", selector: { entity: { multiple: true } } },
          { name: "only_active", selector: { boolean: {} } },
          { name: "hide_unavailable", selector: { boolean: {} } },
          ...(["group", "scene", "zone"].includes(source) ? [] : [{ name: "include_hidden", selector: { boolean: {} } }]),
        ],
      },
      {
        type: "expandable",
        name: "",
        title: "Colours",
        schema: [
          { name: "state_color", selector: { boolean: {} } },
          { name: "color", selector: { ui_color: {} } },
          { name: "off_color", selector: { ui_color: {} } },
        ],
      },
      {
        type: "expandable",
        name: "",
        title: "Tap and hold",
        schema: [
          { name: "tap_action", selector: { ui_action: {} } },
          { name: "hold_action", selector: { ui_action: {} } },
        ],
      },
    ];
  }

  // Handles a change in the main form: drops the settings of sources that
  // are no longer chosen and removes empty values, then saves.
  _mainChanged(value) {
    const next = { ...value };
    const sources = [...new Set(toList(next.source))].filter((name) => name in SOURCE_KEYS);
    next.source = sources.length > 1 ? sources : sources[0];
    for (const [type, key] of Object.entries(SOURCE_KEYS)) {
      if (!sources.includes(type)) delete next[key];
    }
    if (sources.length < 2 || next.combine === "all") delete next.combine;
    // Keep the sort out of the config while it is just the default, so the
    // default can follow the choices (by group once several are picked).
    if (next.sort) {
      const sort = next.sort;
      const rest = { ...next, sort: undefined };
      if (sort === sortModeOf({ ...this._config, sort: undefined }) && !this._config.sort) next.sort = undefined;
      else if (sort === sortModeOf(rest)) next.sort = undefined;
    }
    if (!next.between_groups) delete next.between_groups;
    // On is the default, so only an explicit off is kept in the config.
    const keepOff = next.state_color === false ? { state_color: false } : {};
    delete next.state_color;
    this._emit({ ...clean({ ...next, overrides: this._config.overrides }), ...keepOff });
  }

  // Shows one folded panel per current entity, keeping the panels that are
  // already there so open ones stay open while the group changes. A big list
  // is built in batches so the editor doesn't freeze while it opens.
  _renderPanels(ids) {
    const wanted = new Set(ids);
    for (const [id, panel] of this._panels) {
      if (!wanted.has(id)) {
        panel.remove();
        this._panels.delete(id);
      }
    }
    let previous = null;
    let created = 0;
    let more = false;
    for (const id of ids) {
      let panel = this._panels.get(id);
      if (!panel) {
        if (created >= BATCH_SIZE) {
          more = true;
          break;
        }
        panel = this._createPanel(id);
        this._panels.set(id, panel);
        created++;
      }
      const override = this._config.overrides?.[id] || {};
      panel._summary.textContent = override.name || this._hass.states[id]?.attributes?.friendly_name || id;
      if (panel._form) {
        panel._form.hass = this._hass;
        panel._form.data = override;
      }
      const expected = previous ? previous.nextSibling : this._list.firstChild;
      if (panel !== expected) this._list.insertBefore(panel, expected);
      previous = panel;
    }
    if (more && !this._frame) {
      this._frame = requestAnimationFrame(() => {
        this._frame = null;
        this._refresh();
      });
    }
  }

  // Builds the folded panel for one entity, a plain details element so it
  // always sizes itself around whatever is inside. Its form is only built when
  // the panel is opened, because a form per entity is what makes a long list slow.
  _createPanel(id) {
    const panel = document.createElement("details");
    panel.className = "panel";
    panel._summary = document.createElement("summary");
    panel.appendChild(panel._summary);
    panel.addEventListener("toggle", () => {
      if (panel.open && !panel._form) this._buildForm(panel, id);
    });
    return panel;
  }

  // Builds the form inside an entity's panel.
  _buildForm(panel, id) {
    const form = document.createElement("ha-form");
    form.className = "pad";
    form.hass = this._hass;
    form.schema = [
      { name: "name", selector: { text: {} } },
      { name: "icon", selector: { icon: {} } },
      { name: "color", selector: { ui_color: {} } },
      { name: "off_color", selector: { ui_color: {} } },
      { name: "attribute", selector: { attribute: { entity_id: id } } },
      { name: "tap_action", selector: { ui_action: {} } },
      { name: "hold_action", selector: { ui_action: {} } },
      { name: "state_only", selector: { boolean: {} } },
      { name: "hide", selector: { boolean: {} } },
    ];
    form.computeLabel = (item) => FIELD_LABELS[item.name] || item.name;
    form.computeHelper = (item) => ENTITY_HELP[item.name] || "";
    form.data = this._config.overrides?.[id] || {};
    form.addEventListener("value-changed", (ev) => {
      ev.stopPropagation();
      this._overrideChanged(id, ev.detail.value);
    });
    panel.appendChild(form);
    panel._form = form;
  }

  // Saves one entity's settings, or removes them when they are all empty.
  _overrideChanged(id, value) {
    const overrides = { ...(this._config.overrides || {}) };
    const cleaned = clean(value);
    if (Object.keys(cleaned).length) overrides[id] = cleaned;
    else delete overrides[id];
    this._emit(clean({ ...this._config, overrides: Object.keys(overrides).length ? overrides : undefined }));
  }

  // Sends the new config up to Home Assistant.
  _emit(config) {
    this._config = config;
    fire(this, "config-changed", { config });
  }
}

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

customElements.define(CARD_TYPE, DynamicGroupEntitiesCard);
customElements.define(`${CARD_TYPE}-editor`, DynamicGroupEntitiesEditor);

window.customCards = window.customCards || [];
window.customCards.push({
  type: CARD_TYPE,
  name: "Dynamic Group Entities",
  description: "Shows every entity in a group, label, area or floor, and updates as the members change.",
  preview: true,
  documentationURL: "https://github.com/MithUK1/dynamic-group-entities",
});

console.info(
  `%c DYNAMIC-GROUP-ENTITIES %c ${VERSION} `,
  "color: white; background: #03a9f4; font-weight: 700;",
  "color: #03a9f4; background: white; font-weight: 700;"
);
