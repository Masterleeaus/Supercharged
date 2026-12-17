import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../../client/src/" + path, import.meta.url), "utf8");
function tokens(block) {
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%;/g)].map(m=>[m[1],m.slice(2).map(Number)]));
}
function luminance([h,s,l]) {
  s/=100;l/=100;
  const a=s*Math.min(l,1-l);
  const f=n=>{const k=(n+h/30)%12,x=l-a*Math.max(-1,Math.min(k-3,9-k,1));return x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4;};
  return 0.2126*f(0)+0.7152*f(8)+0.0722*f(4);
}
function contrast(a,b) {
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}
const css=read("index.css");
const light=tokens(css.split(":root {")[1].split(/\r?\n}/)[0]);
const dark={...light,...tokens(css.split(".dark {")[1].split(/\r?\n}/)[0])};
const pairs=[["foreground","background",4.5],["card-foreground","card",4.5],["sidebar-foreground","sidebar",4.5],["primary-foreground","primary",4.5],["muted-foreground","muted",4.5],["muted-foreground","card",4.5],["destructive-foreground","destructive",4.5],["input","background",3],["input","card",3],["ring","background",3],["ring","card",3],["secondary-foreground","secondary",4.5],["sidebar-accent-foreground","sidebar-accent",4.5],["popover-foreground","popover",4.5],["destructive","background",4.5],["destructive","card",4.5],["primary","card",4.5]];
for (const [mode,theme] of [["light",light],["dark",dark]]) test(mode+" default token contrast",()=>{
  for(const [fg,bg,min] of pairs) assert.ok(contrast(theme[fg],theme[bg])>=min,mode+" "+fg+"/"+bg+" contrast");
});
test("shared mobile controls retain larger targets and keyboard rings",()=>{
  const button=read("components/ui/button.tsx");
  assert.match(button,/min-h-11 md:min-h-9/);
  assert.match(button,/h-11 w-11 md:h-9 md:w-9/);
  assert.match(button,/focus-visible:ring-2 focus-visible:ring-ring/);
  for (const path of ["input","select"]) assert.match(read("components/ui/"+path+".tsx"),/h-11 md:h-9 w-full min-w-0/);
});
test("dialogs and sheets expose mobile close controls and viewport bounds",()=>{
  const dialog=read("components/ui/dialog.tsx");
  assert.match(dialog,/max-h-\[calc\(100dvh_-_2rem\)\] overflow-y-auto/);
  assert.match(dialog,/!hideCloseButton && "pt-14 sm:pt-14"/);
  for(const path of ["dialog","sheet"]) assert.match(read("components/ui/"+path+".tsx"),/h-11 w-11 items-center justify-center/);
});
test("mobile drawer has a visible close action and avoids editing shortcuts",()=>{
  const sidebar=read("components/ui/sidebar.tsx");
  assert.match(sidebar,/max-w-\[calc\(100vw_-_1rem\)\] p-0 pt-12/);
  assert.doesNotMatch(sidebar,/\[&>button\]:hidden/);
  assert.match(sidebar,/aria-expanded=\{isMobile \? openMobile : open\}/);
  assert.match(sidebar,/!event.repeat && !event.isComposing/);
  assert.match(sidebar,/event.target.isContentEditable/);
});
test("cards remain responsive and custom brand overrides are preserved",()=>{
  const card=read("components/ui/card.tsx");
  assert.match(card,/shadcn-card min-w-0/);
  assert.match(card,/p-4 md:p-6/);
  assert.match(card,/flex flex-wrap items-center gap-2/);
  const branding=read("components/BrandingProvider.tsx");
  assert.match(branding,/el.style.setProperty\(varName, hsl\)/);
});
