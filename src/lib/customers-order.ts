/** Customer list order: surname, then first name; customers without a name go last. */
export const SURNAME_ORDER = "lower(c.last_name) nulls last, lower(c.first_name) nulls last, lower(c.name)";
