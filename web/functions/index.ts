// Placeholder until the Overview page exists.
export const onRequestGet: PagesFunction = ({ request }) => Response.redirect(new URL("/teams", request.url).href, 302);
