/**
 * The keys a player may name, by the string they type: for a shortcut (-assign, with modifiers) or alone, for a
 * special command (-assignSpecialCommand). A module of its own, importing nothing, for the slide to read it too.
 *
 * Letters and digits are the keys bearing them on the player's own layout: on an AZERTY keyboard, "a" is the key
 * marked A, "1" the key marked & and 1. The other keys of the main block (OSKEY_OEM_*) are each at a place of the
 * keyboard, bearing a different character on each layout: they have a name of their own ("oem1"), and the character
 * they type unshifted as an alias, when it names one key on both layouts. A character an AZERTY and a QWERTY
 * keyboard type on two different keys (";", "'", "-") is left out: only the name of the key reaches either of them.
 *
 * Lower case, all of them: what a player types is lowered before it is looked for. No name may be modifiers (c, s)
 * followed by another name, for a shortcut to be read one way only (see findOsKeyNameAtEnd).
 */
export const string2AcceptedOsKey: { [x: string]: oskeytype } = {
    // digits: on an AZERTY keyboard, the keys of the digit row, shifted or not
    '0': OSKEY_0,
    '1': OSKEY_1,
    '2': OSKEY_2,
    '3': OSKEY_3,
    '4': OSKEY_4,
    '5': OSKEY_5,
    '6': OSKEY_6,
    '7': OSKEY_7,
    '8': OSKEY_8,
    '9': OSKEY_9,

    a: OSKEY_A,
    b: OSKEY_B,
    c: OSKEY_C,
    d: OSKEY_D,
    e: OSKEY_E,
    f: OSKEY_F,
    g: OSKEY_G,
    h: OSKEY_H,
    i: OSKEY_I,
    j: OSKEY_J,
    k: OSKEY_K,
    l: OSKEY_L,
    m: OSKEY_M,
    n: OSKEY_N,
    o: OSKEY_O,
    p: OSKEY_P,
    q: OSKEY_Q,
    r: OSKEY_R,
    s: OSKEY_S,
    t: OSKEY_T,
    u: OSKEY_U,
    v: OSKEY_V,
    w: OSKEY_W,
    x: OSKEY_X,
    y: OSKEY_Y,
    z: OSKEY_Z,

    // the other keys of the main block, by name, then by character: QWERTY | AZERTY
    oem1: OSKEY_OEM_1, // ; | $
    oem2: OSKEY_OEM_2, // / | :
    oem3: OSKEY_OEM_3, // ` | ù
    oem4: OSKEY_OEM_4, // [ | )
    oem5: OSKEY_OEM_5, // \ | *
    oem6: OSKEY_OEM_6, // ] | ^
    oem7: OSKEY_OEM_7, // ' | ²
    oem8: OSKEY_OEM_8, // (none) | !
    oem102: OSKEY_OEM_102, // < on the keyboards that have it, left of the bottom row
    comma: OSKEY_OEM_COMMA, // , | ,
    period: OSKEY_OEM_PERIOD, // . | ;
    minus: OSKEY_OEM_MINUS, // - | (none)
    plus: OSKEY_OEM_PLUS, // = | =
    $: OSKEY_OEM_1,
    '/': OSKEY_OEM_2,
    ':': OSKEY_OEM_2,
    '`': OSKEY_OEM_3,
    ù: OSKEY_OEM_3,
    '[': OSKEY_OEM_4,
    ')': OSKEY_OEM_4,
    '\\': OSKEY_OEM_5,
    '*': OSKEY_OEM_5,
    ']': OSKEY_OEM_6,
    '^': OSKEY_OEM_6,
    '²': OSKEY_OEM_7,
    '!': OSKEY_OEM_8,
    '<': OSKEY_OEM_102,
    ',': OSKEY_OEM_COMMA,
    '.': OSKEY_OEM_PERIOD,
    '=': OSKEY_OEM_PLUS,

    // numpad
    n0: OSKEY_NUMPAD0,
    n1: OSKEY_NUMPAD1,
    n2: OSKEY_NUMPAD2,
    n3: OSKEY_NUMPAD3,
    n4: OSKEY_NUMPAD4,
    n5: OSKEY_NUMPAD5,
    n6: OSKEY_NUMPAD6,
    n7: OSKEY_NUMPAD7,
    n8: OSKEY_NUMPAD8,
    n9: OSKEY_NUMPAD9,
    'n+': OSKEY_ADD,
    'n-': OSKEY_SUBTRACT,
    'n*': OSKEY_MULTIPLY,
    'n/': OSKEY_DIVIDE,
    'n.': OSKEY_DECIMAL,

    // function keys
    f1: OSKEY_F1,
    f2: OSKEY_F2,
    f3: OSKEY_F3,
    f4: OSKEY_F4,
    f5: OSKEY_F5,
    f6: OSKEY_F6,
    f7: OSKEY_F7,
    f8: OSKEY_F8,
    f9: OSKEY_F9,
    f10: OSKEY_F10,
    f11: OSKEY_F11,
    f12: OSKEY_F12,
    f13: OSKEY_F13,
    f14: OSKEY_F14,
    f15: OSKEY_F15,
    f16: OSKEY_F16,
    f17: OSKEY_F17,
    f18: OSKEY_F18,
    f19: OSKEY_F19,
    f20: OSKEY_F20,
    f21: OSKEY_F21,
    f22: OSKEY_F22,
    f23: OSKEY_F23,
    f24: OSKEY_F24,

    // edition and moves; not enter, which opens the chat
    esc: OSKEY_ESCAPE,
    space: OSKEY_SPACE,
    tab: OSKEY_TAB,
    backspace: OSKEY_BACKSPACE,
    ins: OSKEY_INSERT,
    del: OSKEY_DELETE,
    home: OSKEY_HOME,
    end: OSKEY_END,
    pageup: OSKEY_PAGEUP,
    pagedown: OSKEY_PAGEDOWN,
    up: OSKEY_UP,
    down: OSKEY_DOWN,
    left: OSKEY_LEFT,
    right: OSKEY_RIGHT,

    // modifiers and locks, to be held alone (a special command): as the key of a shortcut, they fire with themselves
    shift: OSKEY_SHIFT,
    lshift: OSKEY_LSHIFT,
    rshift: OSKEY_RSHIFT,
    ctrl: OSKEY_CONTROL,
    lctrl: OSKEY_LCONTROL,
    rctrl: OSKEY_RCONTROL,
    alt: OSKEY_ALT,
    lalt: OSKEY_LALT,
    ralt: OSKEY_RALT,
    capslock: OSKEY_CAPSLOCK,
    numlock: OSKEY_NUMLOCK,
    scrolllock: OSKEY_SCROLLLOCK,
    pause: OSKEY_PAUSE,
    menu: OSKEY_APPS,
}

/**
 * The longest name of a key ending that string, or undefined: what is before it can only be modifiers. In bytes, as
 * Lua counts them, which a name of several bytes ("ù", "²") ends the same.
 */
export const findOsKeyNameAtEnd = (str: string) => {
    for (let length = str.length; length >= 1; length--) {
        const name = str.substring(str.length - length)

        if (string2AcceptedOsKey[name] !== undefined) {
            return name
        }
    }

    return undefined
}
