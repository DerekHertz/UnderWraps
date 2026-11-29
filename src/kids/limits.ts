// The kids screen's limits, apart from the zod parsers in ./input so a client form can read them
// without bundling zod (#75).

/** A kid's display name, as `members_display_name_length` allows it. */
export const KID_NAME_MAX = 80;
