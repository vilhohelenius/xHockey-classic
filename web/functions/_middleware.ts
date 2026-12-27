// Classic xHockey has moved into the new xHockey app: every address redirects there (301), to the matching page where one exists.
const TO = "https://xhockey-app.pages.dev";
const MAP: [RegExp, string][] = [
  [/^\/(player\/\d+|team\/[A-Za-z]{3}|compare|glossary|methodology)\/?$/, "/$1"],
  [/^\/(players|goalies|teams|lines)\/?$/, "/stats/$1"],
];

export const onRequest: PagesFunction = async ({ request }) => {
  const url = new URL(request.url);
  const hit = MAP.find(([re]) => re.test(url.pathname));
  const path = hit ? url.pathname.replace(hit[0], hit[1]) : "/";
  return Response.redirect(TO + path + (hit ? url.search : ""), 301);
};
