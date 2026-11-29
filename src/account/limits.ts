// The account page's limits, apart from the zod parsers in ./input so a client form can read them
// without bundling zod (#75).

/** Your name in your family, as `members_display_name_length` allows it. */
export const DISPLAY_NAME_MAX = 80;
