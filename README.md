<p align="center">
  <img src="https://raw.githubusercontent.com/MithUK1/dynamic-group-entities/main/docs/icon.svg" alt="Dynamic Group Entities" width="96">
</p>

# Dynamic Group Entities

A Home Assistant dashboard card that shows **everything in a group, room, label
or similar**, and keeps itself up to date.

## Why use it

Normally when you build a dashboard card you pick each entity by hand. Add a
new light to the house and you have to go back and add it to the card too.

With this card you point at a **group** (or a room, a label, a floor and so on)
instead. The card shows whatever is in it right now. Add a light to the group
and it appears on the dashboard on its own. Remove one and it disappears.
Nothing to edit, nothing to reload.

You can also give any entity its own icon, colour and name, show an extra detail
such as brightness or battery level, and choose how it all looks.

## Real life examples

**Christmas or Halloween lights.** You buy a few smart plugs and string lights
for the season. Make a group called "Christmas lights" and add them. One card
shows them all, with a switch on each. Buy another set next week, add it to the
group, and it is on the card. Next December the card is still there, so you only
add new things.

**Batteries.** Give every battery powered sensor and remote the label
"Battery". One card lists them all with their battery level. When you fit a new
sensor, label it and it joins the list. Nothing to edit on the dashboard.

**A room that grows.** Show everything in the Kitchen area. Add a new smart plug
and put it in the Kitchen, and it appears on its own.

**Who is home.** A list of the people in the Home zone, changing as people come
and go.

**Before you go to bed.** Everything on the Ground floor that is still on: pick
the floor, add the entity types light and switch, and turn on "Only entities
that are on". The card only shows what you still need to switch off.

**Guests staying.** Make a group "Guest room" with the lamp, the heater and the
TV. Add or remove things as the room changes and the card follows.

The idea is the same each time: decide the group once, and let Home Assistant do
the rest.

- [Quick start](#quick-start)
- [Install](#install)
- [Setting up the card](#setting-up-the-card)
- [Choosing where the entities come from](#choosing-where-the-entities-come-from)
- [Using more than one source](#using-more-than-one-source)
- [Dividers, spacers and headings](#dividers-spacers-and-headings)
- [Changing one entity](#changing-one-entity)
- [The right controls for each entity](#the-right-controls-for-each-entity)
- [Tap and hold](#tap-and-hold)
- [Examples](#examples)
- [All the options](#all-the-options)
- [Troubleshooting](#troubleshooting)

## Quick start

Once it is [installed](#install):

1. Open a dashboard, select **Edit**, then **Add card**.
2. Search for **Dynamic Group Entities** and choose it.
3. The card starts by showing who is at home. That already works and updates
   as people come and go.
4. Change **Show entities from** to what you want, such as **Group**, and
   pick the group underneath.
5. Select **Save**.

The same starter card in YAML:

```yaml
type: custom:dynamic-group-entities
source: zone
zone: zone.home
```

To use YAML, open the card, select the three dots, then **Show code editor**.

## Install

### From the Marketplace (recommended)

1. Go to **Settings > Marketplace**.
2. Search for **Dynamic Group Entities** and open it.
3. Select **Install**, then reload your browser.

### From a link

If you can't find it in the search:

1. In **Settings > Marketplace**, select **Add from link** in the upper-right
   corner.
2. Enter `MithUK1/dynamic-group-entities` and select **Add**. If it asks for a
   type, choose **Dashboard**.
3. Open **Dynamic Group Entities** in the list, select **Install**, then reload
   your browser.

### By hand

1. Copy `dynamic-group-entities.js` to `/config/www/dynamic-group-entities/`.
2. Go to **Settings > Dashboards**, open the three dot menu, choose
   **Resources** and add `/local/dynamic-group-entities/dynamic-group-entities.js`
   as a **JavaScript module**.
3. Reload your browser.

## Setting up the card

The editor goes from top to bottom. Everything after the first choice is
optional.

| In the editor | What it does | YAML |
| --- | --- | --- |
| **Show entities from** | Where the entities come from: a group, a room, a label and so on. Tick one, then pick which one in the box that appears | `source` and the matching key, see [below](#choosing-where-the-entities-come-from) |
| **Title** | The heading. Leave empty to use the name of the group, area or floor | `title: Downstairs` |
| **Icon** | A small icon beside the title | `icon: mdi:lightbulb-group` |
| **Layout** | **List** (one per row), **Buttons** or **Tiles** (a grid), **Chips** (small labels that wrap) | `layout: buttons` |

Then four folded sections:

**How it looks**

| In the editor | What it does | YAML |
| --- | --- | --- |
| Columns | How many sit side by side (buttons and tiles only) | `columns: 3` |
| Sort by | Name, state, area, entity type, or the order they are found in | `sort: state` |
| Reverse the order | Flip the sort | `sort_reverse: true` |
| Between each group | A divider line or a heading where one group ends and the next begins (only when sorted by group) | `between_groups: divider` or `heading` |
| Show names | Turn off to show only icons | `show_name: false` |
| Show the state | The state is the current value, like On or 21.5 °C. Turn off to hide it | `show_state: false` |
| Show switches and buttons | List layout only. Home Assistant's own rows, with the right control on each, see [below](#the-right-controls-for-each-entity) | `show_controls: false` |
| Show an attribute instead of the state | Extra details such as brightness or battery level | `attribute: brightness` |
| Most entities to show | Cut the list off after this many | `limit: 10` |

**Choose which entities**

| In the editor | What it does | YAML |
| --- | --- | --- |
| Only these entity types | Keep only some kinds, such as lights | `only_domains: [light]` |
| Leave out these entities | Never show these, even if they join the group | `exclude: [light.hall]` |
| Only entities that are on or active | Hide anything off, closed or idle | `only_active: true` |
| Hide unavailable entities | Hide anything Home Assistant can't reach | `hide_unavailable: true` |
| Include hidden and diagnostic entities | Bring back the technical ones that are normally skipped | `include_hidden: true` |

**Colours**

| In the editor | What it does | YAML |
| --- | --- | --- |
| Colour icons by state | On by default. Icons take their colour from what the entity is doing, as in Home Assistant's own cards | `state_color: false` |
| Colour when on | Icon colour for things that are on. Lights use their own colour if you leave this empty | `color: amber` |
| Colour when off | Icon colour for things that are off | `off_color: grey` |

Colours can be a name from the colour picker (`red`, `amber`, `teal` and so
on), a hex code like `#ff8800`, or any CSS colour.

**Tap and hold**

What happens when you tap or press and hold an entity. See
[Tap and hold](#tap-and-hold).

At the bottom, **Each entity** lists what the card is showing right now, so you
can [change one entity](#changing-one-entity).

## Choosing where the entities come from

Pick one of these under **Show entities from**. Each one adds a box to choose
from.

| Choose | Shows | Good for |
| --- | --- | --- |
| **Group** | Everything in a group | "All downstairs lights" |
| **Scene** | The entities a scene controls | "What does Movie night change?" |
| **Zone** | Who is in a zone right now | "Who is home?" |
| **Device** | Everything one device provides | A smart plug's switch, power and energy |
| **Label** | Everything tagged with a label | "All battery powered things" |
| **Area** | Everything in a room | "Everything in the kitchen" |
| **Floor** | Everything in all the rooms on a floor | "Everything upstairs" |
| **Entity type** | Every entity of one kind | "Every door sensor" |

The card works out the list again whenever the group, label or room changes, so
it stays correct by itself.

### A group

Groups are made under **Settings > Devices & services > Helpers > Create helper
> Group**. You can make a light group, sensor group, switch group and so on, and
add the entities to it. Older groups from your configuration files work too.

```yaml
type: custom:dynamic-group-entities
source: group
entity: light.downstairs_lights
```

Groups inside the group are opened too, so a group of groups shows one list.

### A scene

```yaml
type: custom:dynamic-group-entities
source: scene
scene: scene.movie_night
```

### People in a zone

```yaml
type: custom:dynamic-group-entities
source: zone
zone: zone.home
```

### A device

```yaml
type: custom:dynamic-group-entities
source: device
device: 0123456789abcdef
```

Use the editor to pick the device. In YAML it is the device's id, which is
awkward to find by hand.

### A label

Labels are made under **Settings > Areas, labels & zones > Labels**. You can put
a label on an entity, a device or an area, and the card finds all of them.

```yaml
type: custom:dynamic-group-entities
source: label
label: battery_powered
```

### An area, or a floor

```yaml
type: custom:dynamic-group-entities
source: area
area: kitchen
```

```yaml
type: custom:dynamic-group-entities
source: floor
floor: upstairs
```

An entity with no area of its own counts as being in its device's area.

### An entity type

```yaml
type: custom:dynamic-group-entities
source: domain
domain: binary_sensor
```

You can type your own if the type isn't in the list. For several at once, use a
list:

```yaml
domain:
  - light
  - switch
```

### Hidden entities

Hidden entities and technical ones (diagnostic or configuration) are skipped
for labels, areas, floors, devices and types, because they would clutter the
list. Turn on **Include hidden and diagnostic entities** to bring them back.
Things a group, scene or zone lists by name are always shown.

### What about NFC tags?

Home Assistant's NFC tags can't hold entities, so there is nothing for this card
to show from one. A **label** does the same job for sets of entities.

## Using more than one source

Tick more than one under **Show entities from** and a box appears for each.
Then choose **When you pick more than one**:

- **Filtered** (the default) keeps only what is in all of them, so each extra
  choice works as a filter. The floor Upstairs and the entity type light shows
  only the lights that are upstairs.
- **Cumulative** shows everything in any of them. The same two choices show
  everything upstairs plus every light in the house.

Filtered is the default because it is what you usually want: pick where to look,
then what to keep.

```yaml
type: custom:dynamic-group-entities
source:
  - floor
  - domain
floor: ground_floor
domain: script
```

That shows only the scripts on the ground floor. To make it cumulative instead:

```yaml
combine: any
```

If the sources have nothing in common, the card says "Nothing is in all of the
chosen sources". With several sources the title is not filled in for you, so add
your own.

## Sorting

Under **How it looks**, **Sort by** has these choices:

- **Alphabetical (A to Z)** sorts everything by name. This is the default when you have picked only one group, label or area.
- **By group, in the order you picked them, then A to Z** keeps each group's
  entities together, with the groups in the order you picked them. It shows up
  once you have picked more than one group, label, area or similar, and uses that
  word in its name, such as "By label". Say you picked the groups Lounge and Hall:
  the Lounge entities come first, A to Z, then the Hall ones.
- **State**, **Area** and **Entity type** sort by those.
- **The group's own order** keeps the order Home Assistant gives.
- **Reverse the order** flips whichever one you chose.

When you pick more than one group (or label, area and so on), the default
changes to "By group", so the group you picked first comes first. You only need
to choose Alphabetical if you want one mixed A to Z list.

To change which group comes first, drag the handle (the three bars) beside each
pick under **Show entities from**, and the list follows. In YAML the order of
the list is the order of the groups:

```yaml
type: custom:dynamic-group-entities
source: group
entity:
  - group.lounge
  - group.hall
sort: source
```

## Dividers, spacers and headings

If you use [Entity Extras](https://github.com/MithUK1/HA-Entity-Extras), you can
add its **Divider**, **Spacer** and **Section** entities to a group, and this
card draws them as separators:

- **Divider** is a thin line.
- **Spacer** is an empty gap.
- **Section** is a heading. It shows the entity's name, or the name you give it
  under **Each entity**.

Put them in the group where you want them. They are not sorted. They stay where
the group puts them, and the entities between two separators are sorted among
themselves, so you get tidy sections that are each in order.

These Entity Extras entities never show up as normal entries. They are left out
of every list made from a label, area, floor, device or entity type, and a
group only uses them as separators. The Entity Extras **Web link** is left out
too.

### Between picked groups

Picking several groups, labels or areas and sorting by group in the order
picked (the default) gives you a **Between each group** choice: **A divider
line**, or **A heading with the group's name**. The card draws these itself, so
you don't need Entity Extras for this. It only applies when sorted by group,
because otherwise the entities are mixed and there is no break to mark.

## Changing one entity

At the bottom of the editor, **Each entity** lists what the card is showing now.
Open any of them to give it:

- its own **name** and **icon**
- its own **colours** for on and off
- an **attribute** to show instead of the state
- its own **tap action** and **hold action**
- **Show the state instead of the control**, to swap a switch or Run button for plain text
- or **Leave this entity out**

In YAML these go under `overrides`, keyed by the entity's id:

```yaml
type: custom:dynamic-group-entities
source: group
entity: light.downstairs_lights
overrides:
  light.porch:
    name: Porch
    icon: mdi:outdoor-lamp
    color: amber
    off_color: grey
    attribute: brightness
  script.reset:
    state_only: true
  light.old_lamp:
    hide: true
```

Settings stay with the entity, so they still apply when the group changes. If the
entity doesn't have the attribute you asked for, its state is shown instead.

## The right controls for each entity

In the **List** layout, every row is one of Home Assistant's own rows, the same
ones its Entities card uses. Home Assistant decides what goes on the right of
each row, so a mixed list of lights, automations and scripts gets the right
control on each row, such as an on/off switch, **Run**, **Activate**, **Press**,
or **Lock**. Nothing is made up by this card, so it follows Home Assistant's
defaults, including your language and any changes Home Assistant makes later.

Tapping a row, and everything else about how it behaves, is Home Assistant's
default too, unless you set a [tap or hold action](#tap-and-hold). Per entity
settings still apply: name, icon, tap and hold action, and colours.

A few things change the rows:

- Choosing an **attribute** shows that attribute on the right instead of the
  control, for the entities that have it.
- Colours are passed to the row's icon. If a theme overrides row icon colours,
  the theme wins.
- Turning off **Show switches and buttons**, **Show names** or **Show the
  state** makes the list use this card's own plain rows instead, because Home
  Assistant's rows can't hide those.

The Buttons, Tiles and Chips layouts don't use rows. Tapping the whole item
switches things that switch, and opens the details for everything else.

## Tap and hold

In the List layout, tapping a row does whatever Home Assistant's row does by
default. In the other layouts, tapping switches
lights, switches, fans, groups, locks, covers, scenes, scripts and buttons, and
opens the details for anything else. Holding always opens the details.

Change it for the whole card, or for one entity under `overrides`:

```yaml
tap_action:
  action: more-info      # toggle, more-info, navigate, url, perform-action, none
hold_action:
  action: none
```

Go to another dashboard page:

```yaml
tap_action:
  action: navigate
  navigation_path: /lovelace/lights
```

Run a service on the entity that was tapped:

```yaml
tap_action:
  action: perform-action
  perform_action: light.turn_on
  data:
    brightness_pct: 50
```

With `perform-action` the tapped entity is the target unless you give a `target`.

## Examples

**Who is home, as chips**

```yaml
type: custom:dynamic-group-entities
source: zone
zone: zone.home
layout: chips
```

**All lights in a group, as buttons, only the ones that are on**

```yaml
type: custom:dynamic-group-entities
source: group
entity: light.downstairs_lights
layout: buttons
only_active: true
```

**Every battery powered thing, showing its battery level**

In the editor: **Label**, pick Battery powered, then under **How it looks** set
**Show an attribute instead of the state** to battery level.

```yaml
type: custom:dynamic-group-entities
source: label
label: battery_powered
title: Batteries
attribute: battery_level
```

**Every open door or window on the ground floor**

```yaml
type: custom:dynamic-group-entities
source: floor
floor: ground_floor
only_domains:
  - binary_sensor
only_active: true
layout: chips
color: red
```

**Everything in the kitchen except the diagnostic sensors, as tiles**

```yaml
type: custom:dynamic-group-entities
source: area
area: kitchen
layout: tiles
columns: 2
```

## All the options

| Option | Default | What it does |
| --- | --- | --- |
| `source` | `group` | `group`, `scene`, `zone`, `device`, `label`, `area`, `floor` or `domain`, or a list of them |
| `entity`, `scene`, `zone`, `device`, `label`, `area`, `floor`, `domain` | | What to show. One value, or a list. Use the key that matches `source`. A group uses `entity` |
| `combine` | `all` | With several sources: `all` is filtered, keeping only what is in every one. `any` is cumulative, adding them together |
| `title` | the group, area or floor name | Heading. Set to an empty string for none |
| `icon` | | A small icon beside the title |
| `layout` | `list` | `list`, `buttons`, `tiles` or `chips` |
| `columns` | automatic | Columns for buttons and tiles |
| `sort` | `name`, or `source` when more than one group, label or area is picked | `name` (A to Z), `source` (by group, see [below](#sorting)), `state`, `area`, `domain` or `none` (the order they were found in) |
| `sort_reverse` | `false` | Reverse the order |
| `between_groups` | none | `divider` or `heading`. Marks where one picked group ends and the next starts. Needs the sort to be by group in the order picked, because that is the only case where the card knows where the break goes |
| `limit` | none | Most entities to show |
| `show_name` | `true` | Show names |
| `show_state` | `true` | Show the state or attribute |
| `show_controls` | `true` | In the List layout, use Home Assistant's own rows with their switch, Run, Activate, Press or Lock. Turn off for plain rows showing the state |
| `attribute` | | Show this attribute instead of the state, for entities that have it |
| `only_domains` | | Only keep these entity types |
| `exclude` | | Entities to leave out |
| `only_active` | `false` | Hide entities that are off, closed, idle and so on |
| `hide_unavailable` | `false` | Hide unavailable entities |
| `include_hidden` | `false` | Include hidden and diagnostic entities |
| `state_color` | `true` | Colour icons by state, like Home Assistant's own cards: a light that is on is yellow, and so on. Set to `false` for plain icons |
| `color` | theme | Icon colour for entities that are on |
| `off_color` | theme | Icon colour for entities that are off |
| `light_colours` | `true` | Lights show their own colour when no `color` is set |
| `empty_text` | `Nothing to show.` | Message when the list is empty |
| `tap_action`, `hold_action` | toggle, more info | See [Tap and hold](#tap-and-hold) |
| `overrides` | | Settings for single entities, see [Changing one entity](#changing-one-entity) |

Settings for one entity under `overrides`: `name`, `icon`, `color`, `off_color`,
`attribute`, `tap_action`, `hold_action`, `state_only` and `hide`.

## Troubleshooting

**The card says "Pick a group to show" or similar.** Choose something under
**Show entities from**, then pick which one in the box that appears.

**A label or area shows fewer entities than I expect.** Hidden entities and
diagnostic ones are skipped. Turn on **Include hidden and diagnostic entities**.
Also check the label or area is set on the entity, its device, or its area.

**A group is listed but its members aren't.** The entity needs a list of entities
in its attributes. Check **Developer tools > States** for an `entity_id`
attribute.

**The attribute doesn't show.** Entities without that attribute show their state
instead. Check the attribute's exact name in **Developer tools > States**.

**The list is long and slow to appear.** Long lists are drawn in batches so the
dashboard stays usable. Use **Most entities to show** or a filter if you only
need some of them.

**The card isn't in the card list.** Reload your browser, and check the resource
is added under **Settings > Dashboards > Resources**.

## Licence

MIT
