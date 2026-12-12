#!/usr/bin/env python3
"""
Generate the game's sounds with the ElevenLabs sound-effects API and write
them to assets/sfx/, with assets/sfx/manifest.js listing them.

    ELEVENLABS_API_KEY=... python3 tools/build_sfx.py            # make what's missing
    python3 tools/build_sfx.py --only cannon_near,splash --force # make these again
    python3 tools/build_sfx.py --process                         # only re-process the raw takes

Every sound below is a prompt, a length, how many takes (the game picks one at
random each time, so a broadside doesn't sound like one sample over and over)
and whether it loops. The raw takes are kept in tools/.sfx-raw/ (not in git),
so changing how they are processed costs nothing. Processing (ffmpeg): one-shots
lose the silence before they start, so a gun goes off on its flash, get a short
fade at the end, and are made mono (the game pans them itself); loops are left
whole so their seams stay seamless. Everything is brought to the same loudness,
and `vol` in the manifest (and in src/client/audio.js) sets the mix.
"""
import argparse
import concurrent.futures as cf
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'tools', '.sfx-raw')
OUT = os.path.join(ROOT, 'assets', 'sfx')
API = 'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_192'
MODEL = 'eleven_text_to_sound_v2'
MUSIC = 'https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192'
TTS = 'https://api.elevenlabs.io/v1/text-to-speech/{}?output_format=mp3_44100_192'
# The crew's voices: original voices made with ElevenLabs' Voice Design (eleven_ttv_v3; none is anyone real)
# and kept in the account's voice library as "Pirate Project: Captain (British)" and so on. Each was
# designed as a 1700s pirate with a light British English accent:
#   captain: a grizzled captain in his fifties, deep, gravelly and commanding
#   bosun:   a burly, loud bosun in his forties, rough, booming and barrel-chested
#   crew:    a wiry young sailor, raspy and excitable, with a wild cackle
VOICES = {'captain': 'aIGoXBcYiI8LnfCN6AJS', 'bosun': 'XchQ4hdHeCu1GPuJ0YJX', 'crew': 'HaGVDAneBoMpsH3VyYka'}

# name: (takes, seconds, prompt, options). options: loop, infl (prompt influence 0..1), lufs (loudness target),
# music (made by ElevenLabs' music model rather than the sound-effects one: at least 10 s, kept in stereo)
S = {}
def sfx(name, n, dur, prompt, **o): S[name] = dict(n=n, dur=dur, prompt=prompt, **o)

# --- guns -------------------------------------------------------------------
sfx('cannon_near', 5, 3.5, 'A single 18th century cast-iron naval cannon fires from the gun deck of a wooden warship, close up: sharp black powder blast, deep thunderous boom, the gun carriage recoils and rumbles back across oak planks')
sfx('cannon_far', 4, 4.0, 'A distant naval cannon shot heard across the open sea, a deep muffled boom rolling and echoing over the water, far away')
sfx('cannon_fort', 3, 4.5, 'A heavy cannon fires from the ramparts of a stone coastal fortress, massive deep boom echoing off thick stone walls, 1700s')
sfx('swivel', 3, 2.5, 'A small swivel gun and a ragged volley of flintlock muskets fired from the rail of a wooden ship, sharp crackling gunshots')
sfx('whistle', 4, 1.5, 'A cannonball whistling and whooshing low overhead as it flies past fast', infl=0.6)
# --- hits -------------------------------------------------------------------
sfx('hit_hull', 5, 2.5, 'A cannonball smashes into the oak hull of a wooden sailing ship: violent crunch of splintering timber, wood splinters flying, debris clattering on deck')
sfx('hit_rig', 3, 2.0, 'A cannonball rips through canvas sails and rigging high above: tearing cloth, ropes snapping, wooden blocks clattering')
sfx('hit_land', 3, 2.0, 'A cannonball slams into a sandy rocky shore, heavy thud, sand and stones spraying')
sfx('splash', 5, 2.0, 'A cannonball plunges into the sea nearby, a heavy deep water splash and the spray falling back')
sfx('mast_fall', 2, 5.0, 'The tall wooden mast of a sailing ship cracks, groans and topples over, rigging ropes snapping, crashing down into the sea with a huge splash')
sfx('explosion', 2, 6.0, "A wooden warship's gunpowder magazine explodes: an enormous deep blast, timbers blown apart, debris raining down into the sea")
sfx('sinking', 2, 8.0, 'A wooden sailing ship sinks: timbers groaning and cracking, sea water rushing in, air bubbling up and gurgling as she goes under')
sfx('fire_start', 2, 2.5, 'Flames suddenly catch and flare up with a whoosh on the tarred deck of a wooden ship')
# --- the ship ---------------------------------------------------------------
sfx('anchor_drop', 2, 4.0, "A heavy iron ship's anchor is let go: a deep splash into the sea and the thick hemp cable running out fast through the hawse, rumbling and rattling")
sfx('anchor_weigh', 2, 5.0, 'Sailors heave round a wooden capstan to raise the anchor: clanking iron pawls, creaking timber, wet cable coming in, men grunting')
sfx('rope_cut', 2, 2.0, "An axe chops through a thick taut ship's cable, the rope snaps and whips away")
sfx('sails_set', 3, 3.5, 'Sailors let fall the canvas sails of a tall ship: heavy cloth unfurling and snapping full of wind with a deep thump, ropes running through wooden blocks')
sfx('sails_furl', 3, 3.5, 'Sailors haul up and furl the heavy canvas sails of a tall ship: cloth rustling and flapping, ropes squeaking through wooden pulleys')
sfx('tack', 2, 3.0, 'The wooden yards of a sailing ship swing round as she tacks: ropes creaking through blocks, the canvas shivers and flaps then fills again with a whump')
sfx('grind', 2, 3.0, 'A wooden ship runs aground: the hull grinding and scraping over rocks and sand, timbers groaning under the strain')
sfx('creak', 6, 2.0, 'A single long deep creak of old wooden ship timbers straining at sea', infl=0.6)
sfx('slap', 5, 1.5, 'A single wave slaps against the wooden side of a ship, water splashing', infl=0.6)
# (No rope and pulley here, and no crowbar, nails or creaking for crate_pry below: they came out as an elephant and a screech.)
sfx('crates', 2, 2.5, "Wet wooden crates and barrels dropped one after another onto a ship's wooden deck: heavy hollow thumps and knocks, water splashing off them")
# (No "roar" in the crowds' prompts: it brought an elephant trumpeting into the cheering.)
sfx('cheer', 2, 3.0, "A crowd of rough sailors on a ship's deck cheer and shout hooray in victory, many men's voices whooping and yelling together")
sfx('oars', 1, 5.0, 'A rowing boat pulling through calm water: oars dipping and splashing, wooden oarlocks creaking')
# --- boarding (src/sim/boarding.js): grapnels, the fight on deck, and how it ends ---
sfx('board_grapple', 3, 3.0, "Iron grappling hooks thrown over a wooden ship's rail, thudding and biting into the timber, ropes hauled taut, two wooden hulls grinding and bumping together")
sfx('gangplank', 3, 2.0, "Heavy wooden boarding planks slam down across onto a ship's deck with loud hollow wooden crashes")
sfx('board_charge', 3, 3.5, "A crowd of pirates roar a fierce battle cry and charge across onto an enemy ship's deck, boots pounding on wooden planks, cutlasses ringing as they are drawn")
sfx('pistol_shot', 4, 1.2, "One single flintlock pistol shot at close range: a sudden sharp loud black powder crack, then a short echo dying away to silence", infl=0.7)
sfx('body_fall', 3, 1.2, 'A man struck down falls heavily onto wooden deck planks with a thud and a groan', infl=0.6)
sfx('huzzah', 3, 4.0, "The victorious crew of an 18th century sailing ship give three rousing cheers, rough men's voices shouting hip hip huzzah, hip hip huzzah, hip hip huzzah")
sfx('bell_victory', 2, 3.5, "A brass ship's bell rung rapidly and joyfully again and again in celebration")
sfx('board_repelled', 2, 4.0, 'Beaten boarders fall back across the planks to their own ship in retreat, men shouting to cut away, axes chopping through ropes, the last few pistol shots')
# (Not trumpets: asked for baroque natural trumpets, the music model blared them like an elephant.)
sfx('fanfare_victory', 3, 10, 'A short triumphant 18th century victory flourish for a small baroque orchestra: bright strings and warm French horns over timpani and a crisp snare drum, a bold, joyful major key melody that ends on a full, held major chord. Stately and regal, smooth and in tune. No trumpets, no solo brass. Instrumental, no vocals.', music=True)
sfx('fanfare_repelled', 2, 10, 'A short somber 18th century naval motif after a lost fight: a slow muffled military snare drum and a falling minor phrase on a lone baroque trumpet, fading away. Instrumental, no vocals.', music=True)
# --- a landing party ashore (src/client/raid.js) ----------------------------
sfx('musket_shot', 5, 1.5, 'A single flintlock musket fired outdoors close by: the flint snaps, a sharp loud black powder crack and a short echo', infl=0.6)
sfx('sword_clash', 6, 1.0, 'Two steel cutlasses clash together in a sword fight: one sharp metallic clang and ring', infl=0.6)
sfx('sword_fight', 3, 3.0, 'A short flurry of a cutlass sword fight outdoors: several quick steel blade clashes and scrapes, men grunting with effort')
sfx('battle_cry', 2, 3.0, 'A band of pirates roar a battle cry and charge up a sandy beach, shouting and yelling')
sfx('boat_beach', 2, 2.5, 'A wooden rowing boat runs up onto a sandy beach with a scrape, men jump out splashing into the shallows')
sfx('fall_cry', 3, 1.2, 'A man grunts and cries out as he is struck down in a fight, falling onto sand', infl=0.6)
sfx('villagers_flee', 2, 3.5, 'Frightened villagers in a small tropical village shout in alarm and run away, doors banging')
# --- ashore and in port -------------------------------------------------------
sfx('gull', 4, 2.0, 'A single seagull calling nearby by the seashore', infl=0.6)
sfx('hammer', 3, 2.5, 'A carpenter hammering wooden pegs into heavy timber with a mallet, a few strokes')
sfx('build', 2, 4.0, 'Carpenters at work: sawing timber with a hand saw and hammering nails into planks')
sfx('coins', 3, 1.5, 'A handful of gold coins poured onto a wooden table, bright metallic clinking')
sfx('bell', 2, 3.0, "A brass ship's bell struck twice, clear ringing tone")
# --- loot (src/client/lootsound.js): searching a box adrift, and things moved in and out of the hold ------
# Each thing put down sounds of what it is made of. punch: squeezed so a short knock is as loud as its first click.
sfx('crate_pry', 2, 2.5, 'The nailed wooden lid of an old crate torn open by hand: dry boards cracking and splintering, wood knocking on wood', infl=0.6, punch=True)
sfx('loot_rummage', 3, 2.0, 'Hands rummaging quickly through the contents of an open wooden crate: things shifted and knocked about, wood and metal clinking, straw rustling', infl=0.6, punch=True)
sfx('crate_open', 3, 1.0, 'The heavy wooden lid of a crate thrown open and dropped back against its side: one loud, solid wooden clank and a short rattle', infl=0.7, punch=True)
sfx('loot_lift', 3, 0.6, 'Picking something up off a wooden shelf: a short soft scrape of wood on wood', infl=0.7, punch=True)
# a lot split in two, or two of a line put together (src/client/lootsound.js), by what the line is
P = dict(infl=0.7, punch=True)
sfx('split_shot', 2, 1.2, 'A few heavy iron cannonballs rolled out of a pile across wooden deck planks: a low rumble and a couple of dull iron clacks', **P)
sfx('merge_shot', 2, 1.2, 'Heavy iron cannonballs rolled together into a pile on a wooden deck: dull iron balls knocking against each other and settling', **P)
sfx('split_chain', 2, 1.0, 'A short length of heavy rusty chain dropped in a heap on thick wooden planks: a dull, heavy clatter of links and a thud', **P)
sfx('merge_chain', 2, 1.0, 'A heavy rusty chain heaped onto another pile of chain on thick wooden planks: a dull, heavy clatter of links settling with a thud', **P)
sfx('split_balls', 2, 1.0, 'A handful of small lead musket balls poured out of a small wooden box onto a table: a quick bright rattling patter', **P)
sfx('merge_balls', 2, 1.0, 'A handful of small lead musket balls poured into a small wooden box: a quick rattling patter that settles', **P)
sfx('split_planks', 2, 1.2, 'A few wooden boards slid off the top of a stack and laid down beside it: wood sliding on wood and a couple of hollow knocks', **P)
sfx('merge_planks', 2, 1.2, 'A few wooden boards laid onto a stack of boards: wood sliding on wood and settling with a hollow knock', **P)
sfx('split_coins', 2, 1.0, 'A few gold coins counted out of a pile onto a wooden table: quick bright clinks one after another', **P)
sfx('merge_coins', 2, 1.0, 'A small stack of gold coins swept into a pile of coins on a wooden table: a bright jingling cascade', **P)
# under anything heavy put down (a gun, a full tray of shot, a bundle of planks), and a heavy thing picked up
sfx('loot_heavy', 3, 0.8, "A very heavy load set down hard on a ship's wooden deck: one deep, low, heavy thud that shakes the boards", infl=0.7, punch=True)
sfx('loot_heave', 2, 0.8, 'A heavy wooden crate dragged a short way across wooden deck planks: a low grinding scrape', infl=0.7, punch=True)
sfx('loot_deny', 2, 0.5, 'A wooden box knocks against another and will not go in: one dull short hollow knock', infl=0.7, punch=True)
sfx('loot_jewels', 3, 1.0, 'A gold necklace and a few jewels dropped into a small wooden box: delicate bright metallic jingling and clinking', infl=0.7, punch=True)
sfx('loot_iron', 3, 1.0, 'Heavy iron cannonballs set down on wooden planks: a solid low thud and a dull metallic clank', infl=0.7, punch=True)
sfx('loot_wood', 3, 1.0, 'A few wooden planks set down on a wooden deck: hollow wooden knocks and a short clatter', infl=0.7, punch=True)
sfx('loot_cloth', 3, 1.0, 'A heavy bolt of cloth dropped onto a wooden table: a soft muffled thump and a fabric rustle', infl=0.7, punch=True)
sfx('loot_crate', 3, 1.0, 'A small wooden crate set down on a wooden deck: one solid hollow thump and a little creak', infl=0.7, punch=True)
sfx('loot_glass', 2, 1.0, 'A glass bottle set down on a wooden table: a short clink of glass and a little liquid sloshing', infl=0.7, punch=True)
# --- paper and buttons ------------------------------------------------------
sfx('paper', 3, 1.0, 'An old parchment map unfolding, a crisp dry paper rustle', infl=0.6)
sfx('page', 2, 1.0, 'Turning one page of an old leather-bound ledger', infl=0.6)
sfx('quill', 2, 1.5, 'A quill pen scratching a quick mark on parchment', infl=0.6)
sfx('click', 3, 0.5, 'A soft short wooden click, like a wooden button being pressed', infl=0.7)
# --- the crew's voices (eleven_v3, which reads the [tags] as how to say it) ----
def say(name, who, *lines): S[name] = dict(n=len(lines), dur=0, voice=who, lines=lines, prompt=' / '.join(lines))
say('vo_fire', 'captain', '[shouting] Fire!', '[shouting] Fire as she bears!', "[shouting] Give 'em a broadside, lads!", "[shouting, fierce] Let 'em have it!")
say('vo_hit', 'crew', "[shouting, alarmed] We're hit!", "[shouting] She's holed, Cap'n!", "[angry shout] Damn their eyes, we're hit!", '[shouting] Splinters! Keep yer heads down!')
say('vo_sails_up', 'captain', '[commanding shout] Make sail!', '[commanding shout] Let fall the topsails!', '[commanding shout] All hands, make sail!')
say('vo_sails_down', 'captain', '[commanding shout] Take in sail!', '[commanding] Shorten sail, lively now!')
say('vo_anchor_drop', 'captain', '[commanding shout] Let go the anchor!', '[commanding shout] Drop anchor!')
say('vo_anchor_weigh', 'bosun', '[bellowing] Heave, ye dogs, heave!', '[bellowing] Weigh anchor! Put yer backs into it!')
say('vo_tack', 'captain', '[commanding shout] Ready about!', "[commanding shout] Helm's a-lee!")
say('vo_fire_aboard', 'crew', '[panicked shouting] Fire! Fire on deck!', '[panicked shouting] Buckets, damn ye, buckets!')
say('vo_pumps', 'bosun', '[bellowing] Man the pumps!', "[bellowing] She's taking water! To the pumps, lads!")
say('vo_mast', 'crew', "[panicked shouting] The mast! She's coming down!", "[shouting] Mast's gone by the board!")
say('vo_aground', 'bosun', '[urgent bellow] Rocks! Hard over, hard over!', "[urgent bellow] She's touching bottom!")
say('vo_enemy_sinking', 'crew', "[gleeful shouting] She's going down!", "[cackling] Ha! Send 'em to the bottom!", '[wild laugh] Har har har!')
say('vo_abandon', 'captain', '[desperate shout] Abandon ship!', "[desperate shout] She's done for! Every man for himself!")
say('vo_board', 'captain', '[roaring] Boarders away!', '[roaring] Grappling hooks over! Take her, lads!', '[roaring] Over the side, and give no quarter!')
say('vo_board_win', 'crew', "[triumphant shout] She's ours!", "[triumphant shout] The prize is ours, lads!", "[triumphant shout] They've struck their colours!")
say('vo_board_lost', 'captain', '[desperate shout] Fall back! Cut the lines!', '[desperate shout] Back to the ship, lads! Back!')
say('vo_plunder', 'crew', '[excited] Gold! Pieces of eight!', "[excited] Haul the loot aboard, lads!")
say('vo_port', 'bosun', '[calling out] Port ahoy!', '[calling out] Harbour off the bow, Cap\'n!')
say('vo_ashore', 'captain', "[gruff] Lower the boat. We're going ashore.")
say('vo_setsail', 'captain', '[commanding] Weigh anchor and hoist the colours, lads! We sail with the tide!')
# --- the player's captain, by where they hail from ------------------------------------------
# A new captain chooses where they hail from (src/sim/origins.js), and their captain speaks in that
# voice: every captain line above is made again as vo_fire.spanish and so on, with a few lines in words
# of their own. A captain who hasn't chosen keeps the captain above. Each voice is an original Voice
# Design voice (eleven_ttv_v3), kept as "Pirate Project: Captain (Spanish)" and so on, designed as a
# captain of the 1700s shouting orders on deck:
#   navy:        a Royal Navy officer in his forties, educated, crisp upper-class English
#   cockney:     a tough captain in his thirties from the London docks, strong Cockney
#   westcountry: a weathered captain in his fifties from Devon, broad West Country, deep and gravelly
#   colonial:    a captain in his thirties born in the American colonies, a trace of English left
#   spanish:     a Spanish captain in his forties, English with a strong Castilian accent
#   french:      a French captain in his forties, English with a strong French accent
ORIGINS = {
    'navy': ('340TTci4xkYtAPfrBjbh', {
        'vo_fire': ('[shouting] Fire!', '[shouting] Fire as she bears!', '[commanding shout] Give them a broadside!', '[shouting, fierce] Let them have it!'),
        'vo_board': ('[roaring] Boarders away!', '[roaring] Grappling hooks over! Take her, lads!', '[roaring] Over the side, for King and country!'),
        'vo_setsail': ('[commanding] Weigh anchor and make sail, gentlemen! We sail with the tide!',)}),
    'cockney': ('L4RMWMmRxq1iYQSmgoJh', {
        'vo_setsail': ("[commanding] Up anchor and run up the colours, me lads! We're off on the tide!",)}),
    'westcountry': ('HOQWlm3Uim3B5y2aXKYY', {
        'vo_fire': ('[shouting] Fire!', '[shouting] Fire as she bears!', "[shouting] Give 'em a broadside, lads!", "[shouting, fierce] Let 'em have it, me hearties!"),
        'vo_setsail': ('[commanding] Weigh anchor and hoist the colours, me hearties! We sail with the tide!',)}),
    'colonial': ('OGyelsffwDyFULUhgXxj', {
        'vo_setsail': ('[commanding] Weigh anchor and hoist the colours, boys! We sail with the tide!',)}),
    'spanish': ('KUVQh1RV8EprljOu0kIh', {
        'vo_fire': ('[shouting] ¡Fuego!', '[shouting] Fire as she bears!', "[shouting] Give 'em a broadside, lads!", "[shouting, fierce] Let 'em have it!"),
        'vo_board': ('[roaring] Boarders away!', '[roaring] Grappling hooks over! Take her, lads!', '[roaring] Over the side, and give no quarter! ¡Vamos!'),
        'vo_setsail': ('[commanding] Weigh anchor and hoist the colours, muchachos! We sail with the tide!',)}),
    'french': ('KkfSyeir4BBaqFOmoLVg', {
        'vo_fire': ('[shouting] Feu!', '[shouting] Fire as she bears!', "[shouting] Give 'em a broadside, lads!", "[shouting, fierce] Let 'em have it!"),
        'vo_board': ('[roaring] Boarders away!', '[roaring] Grappling hooks over! Take her, lads!', '[roaring] Over the side, and give no quarter! En avant!'),
        'vo_setsail': ('[commanding] Weigh anchor and hoist the colours, mes amis! We sail with the tide!',)}),
}
# And a woman captain from each, described the same way but as a woman ("..., a woman in her forties ...";
# the Spanish and French with a thick, heavy accent): their sets are vo_fire.spanish-f and so on, chosen by the
# player's choice of voice. (An origin missing here would have no woman captain, and play the man's.)
# Spain's and France's are the third of the three voices the design gave, as with their men.
WOMEN = {'navy': 'bWZIfU4lHNkyW0xIkTtw', 'cockney': 'thC6oYomsD3Gyk7ZsUdt', 'westcountry': 'ylnrVNeRNKeTCWcmVfd4',
         'colonial': 'iBj0ZB4h1yaGtxjkKuRM', 'spanish': 'UDaKUso6n5ZAEJ98DMQh', 'french': '9ht0uRsZSbhZOrwkBt3z'}
CAPTAIN = [n for n, s in list(S.items()) if s.get('voice') == 'captain']
for o, (vid, own) in ORIGINS.items():
    for key, voice in [(o, vid), (o + '-f', WOMEN.get(o))]:
        if not voice: continue
        VOICES['captain.' + key] = voice
        for n in CAPTAIN:
            lines = own.get(n, S[n]['lines'])
            S[f'{n}.{key}'] = dict(n=len(lines), dur=0, voice='captain.' + key, lines=lines, prompt=' / '.join(lines), origin=key)
# Lines of a captain who has taken a side: vo_fire.spanish-f.crown and so on. The game mixes them in with the
# captain's usual lines (src/client/soundscape.js), and vo_join and vo_outlaw are heard only from these.
# {lads} is how each captain hails the crew.
LADS = {'navy': 'gentlemen', 'cockney': 'me lads', 'westcountry': 'me hearties', 'colonial': 'boys', 'spanish': 'muchachos', 'french': 'mes amis'}
SIDES = {
    'crown': {
        'vo_setsail': ("[commanding] Weigh anchor and make sail, {lads}, in the King's name! We sail with the tide!",),
        'vo_fire': ('[shouting] Fire, for King and country!',),
        'vo_board': ("[roaring] Boarders away, in the King's name!", "[roaring] Take her, {lads}! She's a prize for the Crown!"),
        'vo_join': ('[proud] A letter of marque, {lads}. We sail for the Crown now.',),
        'vo_outlaw': ("[grim] They've named us outlaws. Every King's ship will want our necks now.",),
    },
    'pirate': {
        'vo_setsail': ('[commanding] Weigh anchor and run up the black flag, {lads}! We sail with the tide!',),
        'vo_fire': ("[shouting, fierce] Let 'em have it, and show no mercy!",),
        'vo_board': ('[roaring] Boarders away! No quarter!', '[roaring] Take her, {lads}! Every man shares alike!'),
        'vo_join': ("[gleeful] We've signed the Articles, {lads}. No flag but the black!",),
    },
}
for o in ORIGINS:
    for key in [k for k in (o, o + '-f') if 'captain.' + k in VOICES]:
        for side, groups in SIDES.items():
            for n, lines in groups.items():
                lines = tuple(l.replace('{lads}', LADS[o]) for l in lines)
                S[f'{n}.{key}.{side}'] = dict(n=len(lines), dur=0, voice='captain.' + key, lines=lines, prompt=' / '.join(lines), origin=key, side=side)
# --- loops ------------------------------------------------------------------
L = dict(loop=True, lufs=-20)
sfx('amb_ocean', 1, 30, 'Open ocean ambience far out at sea: deep rolling swell, waves washing and breaking softly, gentle wind, no birds', **L)
sfx('amb_wind', 1, 24, "Strong steady sea wind blowing and whistling through a sailing ship's rigging and taut ropes", **L)
sfx('amb_wash', 1, 24, 'A wooden sailing ship under way: sea water rushing and gurgling along the hull, the bow wave hissing', **L)
sfx('amb_creak', 1, 26, 'An old wooden sailing ship at sea: timbers and masts creaking and groaning gently with the roll, ropes straining', **L)
sfx('amb_luff', 1, 16, 'Large canvas sails flapping and shaking loudly in the wind, luffing, heavy cloth snapping', **L)
sfx('amb_fire', 1, 20, 'A large fire burning on the deck of a wooden ship: roaring flames, crackling and popping timber', **L)
sfx('amb_pumps', 1, 16, "Sailors working a ship's chain pump: rhythmic clanking and creaking of the pump handles, water gushing out across the deck", **L)
sfx('amb_surf', 1, 26, 'Waves breaking and crashing on a tropical sandy beach, surf washing up the shore and drawing back', **L)
sfx('amb_harbour', 1, 30, 'A busy Caribbean colonial harbour in the 1700s: distant voices of sailors and dockworkers, seagulls, creaking moored ships, water lapping on wooden piers', **L)
sfx('amb_jungle', 1, 30, 'A tropical Caribbean island by the sea: exotic birds calling, insects buzzing, palm leaves rustling in the breeze, distant surf', **L)
sfx('amb_lap', 1, 24, 'Calm water lapping gently against the wooden hull of a ship at anchor, ropes tapping softly on the mast', **L)
sfx('amb_cabin', 1, 30, "Inside a captain's cabin on a wooden ship at sea: timbers creaking softly, muffled waves against the hull, a lantern swinging on its hook", **L)
sfx('amb_melee', 1, 24, 'A fierce boarding action on the deck of an 18th century wooden sailing ship: dozens of men fighting hand to hand, cutlasses clashing, pistols and muskets firing, men shouting and screaming, boots stamping on wooden planks', **L)
sfx('amb_raid', 1, 20, 'A raiding party ashore in the distance: men shouting and yelling, sporadic musket shots, clashing cutlasses', **L)


def generate(name, i):
    spec = S[name]
    path = os.path.join(RAW, f'{name}_{i}.mp3')
    if spec.get('voice'):
        url = TTS.format(VOICES[spec['voice']])
        body = {'text': spec['lines'][i], 'model_id': 'eleven_v3', 'voice_settings': {'stability': 0.5}}
    elif spec.get('music'):
        url, body = MUSIC, {'prompt': spec['prompt'], 'music_length_ms': int(max(10, spec['dur']) * 1000), 'force_instrumental': True}
    else:
        url, body = API, {'text': spec['prompt'], 'duration_seconds': spec['dur'], 'prompt_influence': spec.get('infl', 0.45), 'model_id': MODEL}
        if spec.get('loop'): body['loop'] = True
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method='POST', headers={
        'Content-Type': 'application/json', 'xi-api-key': os.environ.get('ELEVENLABS_API_KEY', ''), 'Accept': 'audio/mpeg'})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                data = r.read()
            with open(path, 'wb') as f: f.write(data)
            return f'{name}_{i}: {len(data) // 1024} kB'
        except urllib.error.HTTPError as e:
            msg = e.read()[:300].decode(errors='replace')
            if e.code in (429, 500, 502, 503) and attempt < 4: time.sleep(4 * (attempt + 1)); continue
            raise RuntimeError(f'{name}_{i}: HTTP {e.code} {msg}')
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt < 4: time.sleep(4 * (attempt + 1)); continue
            raise RuntimeError(f'{name}_{i}: {e}')


def measure(path):
    """Integrated loudness (LUFS) and true peak (dBTP) of a file."""
    out = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    summary = out[out.rfind('Summary:'):]
    lufs = float(re.search(r'I:\s+(-?[\d.]+) LUFS', summary).group(1))
    peak = float(re.search(r'Peak:\s+(-?[\d.inf]+) dBFS', summary).group(1))
    return lufs, peak


def duration(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip()
    return float(out) if out and out != 'N/A' else 0.0


def process(name, i):
    spec = S[name]
    src, dst = os.path.join(RAW, f'{name}_{i}.mp3'), os.path.join(OUT, f'{name}_{i}.mp3')
    loop = bool(spec.get('loop'))
    tmp = dst + '.wav'
    # bring the peak up first, so the silence thresholds mean the same for a quiet take as a loud one
    _, peak0 = measure(src)
    pre = f'volume={-1.0 - peak0:.2f}dB,' if peak0 > -90 else ''
    mono = ['-ac', '1'] if not loop and not spec.get('music') else []
    run = lambda chain: subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-af', chain, '-ar', '44100'] + mono + [tmp], check=True)
    # punch: a short sound squeezed so its body is as loud as its first knock (things put down in the inventory)
    punch = ',acompressor=threshold=0.04:ratio=8:attack=1:release=60:makeup=4,alimiter=limit=0.89:level=false' if spec.get('punch') else ''
    trimmed = False
    if not loop:
        # drop the quiet lead-in, then a short fade so nothing ends on a click
        run(pre + 'silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.01,areverse,'
            'silenceremove=start_periods=1:start_threshold=-55dB,afade=t=in:d=0.12,areverse,afade=t=in:d=0.004' + punch)
        trimmed = duration(tmp) >= 0.15
    if not trimmed: run(pre + 'anull' + punch)      # a loop, or a take the trim would have emptied: keep it whole
    lufs, peak = measure(tmp)
    target = spec.get('lufs', -16)
    # too short to measure (under 0.4 s): its peak brought to -1 dB, as the rest are at most
    gain = min(target - lufs, -1.0 - peak) if lufs > -70 else -1.0 - peak
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', tmp, '-af', f'volume={gain:.2f}dB',
                    '-codec:a', 'libmp3lame', '-b:a', '128k' if loop or spec.get('music') else '96k', dst], check=True)
    os.remove(tmp)
    d = duration(dst)
    return name, i, d, lufs, gain


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', help='comma-separated sound names')
    ap.add_argument('--force', action='store_true', help='generate again even if the raw take exists')
    ap.add_argument('--process', action='store_true', help='no API calls: only process the raw takes')
    ap.add_argument('--jobs', type=int, default=4)
    a = ap.parse_args()
    names = a.only.split(',') if a.only else list(S)
    for n in names:
        if n not in S: sys.exit(f'no sound called {n}')
    os.makedirs(RAW, exist_ok=True); os.makedirs(OUT, exist_ok=True)

    if not a.process:
        todo = [(n, i) for n in names for i in range(S[n]['n']) if a.force or not os.path.exists(os.path.join(RAW, f'{n}_{i}.mp3'))]
        print(f'generating {len(todo)} takes, {sum(S[n]["dur"] for n, _ in todo):.0f} s of audio')
        failed = []
        with cf.ThreadPoolExecutor(a.jobs) as ex:
            for f in cf.as_completed([ex.submit(generate, n, i) for n, i in todo]):
                try: print(f.result(), flush=True)
                except RuntimeError as e: print('FAILED', e, flush=True); failed.append(str(e))
        if failed: sys.exit(f'{len(failed)} takes failed')

    jobs = [(n, i) for n in S for i in range(S[n]['n']) if os.path.exists(os.path.join(RAW, f'{n}_{i}.mp3')) and n in names]
    with cf.ThreadPoolExecutor(os.cpu_count() or 4) as ex:
        for n, i, d, lufs, gain in ex.map(lambda j: process(*j), jobs):
            print(f'{n}_{i}: {d:.2f} s, {lufs:.1f} LUFS, {gain:+.1f} dB')

    # the manifest covers every sound with all its takes on disk
    man = {}
    for n, spec in S.items():
        files = [f'{n}_{i}.mp3' for i in range(spec['n']) if os.path.exists(os.path.join(OUT, f'{n}_{i}.mp3'))]
        if files: man[n] = {'files': files, **({'loop': True} if spec.get('loop') else {}), **({'music': True} if spec.get('music') else {}),
                              **({'origin': spec['origin']} if spec.get('origin') else {})}
    with open(os.path.join(OUT, 'manifest.js'), 'w') as f:
        f.write('// Written by tools/build_sfx.py: every sound and its takes, generated with ElevenLabs.\n')
        f.write('export default ' + json.dumps(man, indent=1) + ';\n')
    print(f'{len(man)} sounds, {sum(len(m["files"]) for m in man.values())} files')


if __name__ == '__main__':
    main()
