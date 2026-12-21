// Vercel serverless function — creates a Stripe Checkout session (or a Nexi XPay payment page when body.provider === "nexi") for VIP Studio orders.
// Requires env var STRIPE_SECRET_KEY (Vercel → Project → Settings → Environment Variables).
// Place this file at /api/create-checkout-session.js in the repo root.

// Prices in cents, defined server-side so the client can't tamper with them.
// Prices before / after DEADLINE (Rome time). Keep in sync with VIP Studio.dc.html
const DEADLINE = new Date("2026-10-16T18:00:00+02:00").getTime();
const PAPERS = {
  // vip-studio.html: test price € 0,50 (end price, no ×1.6)
  "170": { label: "170gsm matte paper", before: 50, after: 50 },
  "170g": { label: "170gsm glossy paper", before: 50, after: 50 },
  "250": { label: "250gsm matte paper", before: 50, after: 50 },
  "250g": { label: "250gsm glossy paper", before: 50, after: 50 },
  // Ruchira, per file of 1.000 bifold (×1.6 applied); quantity = files (1–10). Keep in sync with vip-studio-ruchira.html
  "r170": { label: "170gsm matte paper", before: 28320, after: 32640, name: "1.000 bifold each file, 4 pages — A3 folded to A4, 170gsm matte paper, double sided full color offset" },
  "r170g": { label: "170gsm glossy paper", before: 29280, after: 35200, name: "1.000 bifold each file, 4 pages — A3 folded to A4, 170gsm glossy paper, double sided full color offset" },
  "r250": { label: "250gsm matte paper", before: 35840, after: 40640, name: "1.000 bifold each file, 4 pages — A3 folded to A4, 250gsm matte paper, double sided full color offset" },
  "r250g": { label: "250gsm glossy paper", before: 38080, after: 42880, name: "1.000 bifold each file, 4 pages — A3 folded to A4, 250gsm glossy paper, double sided full color offset" },
  "q170": { label: "170gsm matte paper", before: 47200, after: 52500, name: "2.000 bifold each file, 4 pages — A3 folded to A4, 170gsm matte paper, double sided full color offset" },
  "q170g": { label: "170gsm glossy paper", before: 51300, after: null, name: "2.000 bifold each file, 4 pages — A3 folded to A4, 170gsm glossy paper, double sided full color offset" },
  "q250": { label: "250gsm matte paper", before: 59200, after: 65100, name: "2.000 bifold each file, 4 pages — A3 folded to A4, 250gsm matte paper, double sided full color offset" },
  "q250g": { label: "250gsm glossy paper", before: 67300, after: 73400, name: "2.000 bifold each file, 4 pages — A3 folded to A4, 250gsm glossy paper, double sided full color offset" },
  "mag": { label: "cover 300gsm, internal 250gsm, all matte", before: 38400, after: 44320, deadline: new Date("2026-10-19T09:00:00+02:00").getTime(), closes: new Date("2026-10-22T09:00:00+02:00").getTime(), name: "250 magazines, 12 pages, A5 — open A4, closed A5, cover 300gsm, internal 250gsm, all matte, double sided full color" },
  "m170": { label: "cover 300gsm, internal 170gsm, all matte", before: 26400, after: 31520, deadline: new Date("2026-10-20T09:00:00+02:00").getTime(), closes: new Date("2026-10-23T09:00:00+02:00").getTime(), name: "250 magazines, 12 pages, A5 — open A4, closed A5, cover 300gsm, internal 170gsm, all matte, double sided full color" },
  "mk": { label: "170gsm matte paper", before: 19520, after: 19520, deadline: new Date("2026-10-16T00:00:00+02:00").getTime(), closes: new Date("2026-10-19T09:00:00+02:00").getTime(), name: "100 full colour bifold — A3 folded to A4, 170gsm matte paper, double sided full colour" },
  // Cat (vip-studio-cat.html), final prices (no ×1.6): Night Shift, order by 09:00 Rome for next-working-day delivery (Mon 26 Oct 09:00 → Tue 27 Oct); later orders roll to the following day, never closes
  "cat20": { label: "20 pages", before: 53100, after: 53100, deadline: new Date("2026-10-23T00:00:00+02:00").getTime(), closes: 8.64e15, name: "500 magazines, 20 pages, A5 — open A4, closed A5, 130gsm glossy, double sided full color" },
  "cat28": { label: "28 pages", before: 69200, after: 69200, deadline: new Date("2026-10-23T00:00:00+02:00").getTime(), closes: 8.64e15, name: "500 magazines, 28 pages, A5 — open A4, closed A5, 130gsm glossy, double sided full color" },
  "catst": { label: "1.000 stickers ø 4 cm", before: 19800, after: 19800, deadline: new Date("2026-10-23T00:00:00+02:00").getTime(), closes: 8.64e15, name: "1.000 stickers — round ø 4 cm, full color" },
  "catst2": { label: "2.000 stickers ø 4 cm", before: 25800, after: 25800, deadline: new Date("2026-10-23T00:00:00+02:00").getTime(), closes: 8.64e15, name: "2.000 stickers — round ø 4 cm, full color" },
  // Arina (vip-studio-arina.html), final prices (no ×1.6): Standard 6–8 wd € 218,62 (112 ×1.22 ×1.6) until Wed 21 Oct 09:00, Express 5–6 wd € 277,18 (142 ×1.22 ×1.6) until Fri 23 Oct 09:00, delivery Fri 30 Oct
  "arina": { label: "130gsm glossy", before: 21862, after: 27718, deadline: new Date("2026-10-21T09:00:00+02:00").getTime(), closes: new Date("2026-10-23T09:00:00+02:00").getTime(), name: "50 magazines, 24 pages, A4 — open A3, closed A4, 130gsm glossy, double sided full color" },
  // Karl (vip-studio-karl.html), final client prices (no ×1.6): Standard 7 wd until Thu 22 Oct 09:00, Fast Track 3 wd until Wed 28 Oct 09:00, then closed
  "karl": { label: "130gsm paper", before: 29700, after: 39300, deadline: new Date("2026-10-22T09:00:00+02:00").getTime(), closes: new Date("2026-10-28T09:00:00+01:00").getTime(), name: "5,000 flyers — A4, 130gsm paper" },
  // Taylor (vip-studio-taylor.html): Flyeralarm Express € 94,56 ×1.8 = € 170,21 (Fast Track, 2 wd) until Tue 10 Nov 09:00, Overnight € 117,64 ×1.8 = € 211,75 (Night Shift, 1 wd) until Wed 11 Nov 09:00, then closed; delivery Thu 12 Nov
  "taylor": { label: "170gsm glossy paper", before: 17021, after: 21175, deadline: new Date("2026-11-10T09:00:00+01:00").getTime(), closes: new Date("2026-11-11T09:00:00+01:00").getTime(), name: "250 flyers — A4, 170gsm glossy paper, double sided full color, one sheet per copy (2-page PDF: page 1 front, page 2 back)" },
  // Posters (vip-studio-posters.html): price per run of 50 A2 posters (one design), 100gsm glossy, supplier × 1.6: Fast Track € 142 × 1.6 = € 227,20 (3 wd, delivery 16 Nov ~90%), Standard € 111 × 1.6 = € 177,60 (7 wd); qty = runs (+/−, 1–20, default 1); double sided; 130gsm (pst2b/pst7b): Fast Track € 123 × 1.6 = € 196,80, Standard € 91 × 1.6 = € 145,60 per run; delivery Mon 16 Nov; Fast Track closes Wed 11 Nov 11:00; Standard closed (7 wd can't make delivery Mon 16 Nov)
  "pst2": { label: "100gsm glossy paper, Fast Track", before: 22720, after: 22720, deadline: new Date("2026-11-11T11:00:00+01:00").getTime(), closes: new Date("2026-11-11T11:00:00+01:00").getTime(), name: "Poster run — 50 copies of one design, A2 42×59.4 cm, 100gsm glossy paper, double sided full color, Fast Track, production 3 working days" },
  "pst7": { label: "100gsm glossy paper, Standard", before: 17760, after: 17760, deadline: new Date("2026-11-12T09:00:00+01:00").getTime(), closes: new Date("2026-11-11T00:00:00+01:00").getTime(), name: "Poster run — 50 copies of one design, A2 42×59.4 cm, 100gsm glossy paper, double sided full color, Standard, production 7 working days" },
  "pst2b": { label: "130gsm glossy paper, Fast Track", before: 19680, after: 19680, deadline: new Date("2026-11-11T11:00:00+01:00").getTime(), closes: new Date("2026-11-11T11:00:00+01:00").getTime(), name: "Poster run — 50 copies of one design, A2 42×59.4 cm, 130gsm glossy paper, double sided full color, Fast Track, production 3 working days" },
  "pst7b": { label: "130gsm glossy paper, Standard", before: 14560, after: 14560, deadline: new Date("2026-11-12T09:00:00+01:00").getTime(), closes: new Date("2026-11-11T00:00:00+01:00").getTime(), name: "Poster run — 50 copies of one design, A2 42×59.4 cm, 130gsm glossy paper, double sided full color, Standard, production 7 working days" },
  // Sarah (vip-studio-sarah.html): fabric banner 12 x 4 ft (366 x 122 cm), final price € 147 per banner (no ×1.6), UPS delivery in Italy included. Night Shift, closes Thu 19 Nov 09:00 Rome, delivery Fri 20 Nov (~90%); qty 1–20
  "sarah": { label: "Fabric banner 12 x 4 ft", before: 14700, after: 14700, deadline: new Date("2026-11-19T09:00:00+01:00").getTime(), closes: new Date("2026-11-19T09:00:00+01:00").getTime(), name: "Fabric banner 12 x 4 ft — 366 x 122 cm, polyester fabric, single sided full color, Night Shift, UPS delivery in Italy included" },
  // Rodolfo (vip-studio-rodolfo.html): photobook A4, 52 pages, cover 250gsm glossy, inside 170gsm, final price € 588 each (no ×1.6), UPS Italy included. Fast Track 3–4 wd, closes Sat 21 Nov 18:00 Rome, delivery Wed 25 – Thu 26 Nov; qty 1–20
  "rodolfo": { label: "Photobook A4, 52 pages", before: 58800, after: 58800, deadline: new Date("2026-11-21T18:00:00+01:00").getTime(), closes: new Date("2026-11-21T18:00:00+01:00").getTime(), name: "Photobook A4, 52 pages — cover 250gsm glossy, inside pages 170gsm, full color, Fast Track 3–4 working days, UPS delivery in Italy included" },
  // Photo poster (vip-studio-photo-poster.html): 60 x 90 cm glossy photo paper 220gsm, laminated, final price € 155 each, UPS to Rimini included. Fast Track, closes Thu 19 Nov 18:00 Rome, delivery Mon 23 Nov; qty 1–20
  "photoposter": { label: "Photo poster 60 x 90 cm", before: 15500, after: 15500, deadline: new Date("2026-11-19T18:00:00+01:00").getTime(), closes: new Date("2026-11-19T18:00:00+01:00").getTime(), name: "Photo poster 60 x 90 cm — glossy photo paper 220gsm, 6-colour pigment inks 2880 x 2880 dpi, protective lamination, Fast Track, UPS delivery to Rimini included" },
  "photopostermatt": { label: "Photo poster 60 x 90 cm, matt lamination", before: 17000, after: 17000, deadline: new Date("2026-11-19T18:00:00+01:00").getTime(), closes: new Date("2026-11-19T18:00:00+01:00").getTime(), name: "Photo poster 60 x 90 cm — glossy photo paper 220gsm, 6-colour pigment inks 2880 x 2880 dpi, matt lamination, Fast Track, UPS delivery to Rimini included" },
  // Test product for vip-studio-test.html — exactly € 1,00, no shipping, no deadline (not ×1.6)
  "test": { label: "Test product", before: 100, after: 100, deadline: 0, name: "Test product — payment check, nothing will be printed" },
  // A0 (vip-studio-a0.html), final price (no ×1.6): € 17 per poster + € 20 UPS shipping per order. Night Shift 1 wd, closes Mon 26 Oct 09:00 Rome, delivery Tue 27 Oct
  "a0": { label: "A0 poster, 180gsm", before: 1700, after: 1700, deadline: new Date("2026-10-26T09:00:00+01:00").getTime(), closes: new Date("2026-10-26T09:00:00+01:00").getTime(), name: "A0 poster — 84,1 x 118,9 cm, 180gsm paper" },
  // Malta (vip-studio-malta.html): € 128 ×1.6 = € 204,80, UPS to Malta included. Night Shift, closes Wed 28 Oct 09:00 Rome, delivery Fri 30 Oct
  "malta": { label: "300 folded leaflets, A4, matte ~170gsm", before: 20480, after: 20480, deadline: new Date("2026-10-28T09:00:00+01:00").getTime(), closes: new Date("2026-10-28T09:00:00+01:00").getTime(), name: "300 folded leaflets — A4, folded in the centre, matte ~170gsm, UPS delivery to Malta included" },
  // Malta 500 flyers A5 double sided: final price € 149 (no ×1.6), UPS to Malta included. Night Shift, closes Thu 29 Oct 09:00 Rome, delivery Fri 30 Oct (90%) / Mon 2 Nov (10%)
  "mtfly": { label: "500 flyers, A5, double sided full color", before: 14900, after: 14900, deadline: new Date("2026-10-29T09:00:00+01:00").getTime(), closes: new Date("2026-10-29T09:00:00+01:00").getTime(), name: "500 flyers — A5, double sided full color" },
  // Sroman (vip-studio-sroman.html): 125 conference programs A5, 8 pages, stapled. ×1.6 applied. Orders close Wed 4 Nov 09:00 Rome
  "sr10": { label: "Matte coated, 10 working days", before: 35040, after: 35040, deadline: 0, closes: new Date("2026-10-22T09:00:00+02:00").getTime(), name: "125 conference programs — A5, 8 pages, stapled, matte coating, double sided full color, production 10 working days" },
  // srn: Normal 7 wd until Tue 27 Oct 09:00, Fast Track 4 wd until Fri 30 Oct 09:00, Night Shift 1 wd until Wed 4 Nov 09:00 (delivery Fri 6 Nov)
  "srn": { label: "Not laminated", tiers: [[new Date("2026-10-27T09:00:00+01:00").getTime(), 12320, "Normal, 7 working days"], [new Date("2026-10-30T09:00:00+01:00").getTime(), 17440, "Fast Track, 4 working days"], [new Date("2026-11-04T09:00:00+01:00").getTime(), 20800, "Night Shift, 1 working day"]], closes: new Date("2026-11-04T09:00:00+01:00").getTime(), name: "125 conference programs — A5, 8 pages, stapled, not laminated, double sided full color" },
  // sra: 3 A3 posters, 3 copies of 1 file — (37 / 70 / 91) ×1.6 for the 3, same tiers as srn
  "sra": { label: "3 posters A3", tiers: [[new Date("2026-10-27T09:00:00+01:00").getTime(), 5920, "Normal, 7 working days"], [new Date("2026-10-30T09:00:00+01:00").getTime(), 11200, "Fast Track, 4 working days"], [new Date("2026-11-04T09:00:00+01:00").getTime(), 14560, "Night Shift, 1 working day"]], closes: new Date("2026-11-04T09:00:00+01:00").getTime(), name: "3 posters A3 — light foam board 5 mm, single sided full color, 3 copies of 1 file" },
  // srp: 3 A2 posters, light foam board 5 mm — 3 × (22 / 54 / 75) ×1.6, same tiers as srn
  "srp": { label: "3 posters A2", tiers: [[new Date("2026-10-27T09:00:00+01:00").getTime(), 10560, "Normal, 7 working days"], [new Date("2026-10-30T09:00:00+01:00").getTime(), 25920, "Fast Track, 4 working days"], [new Date("2026-11-04T09:00:00+01:00").getTime(), 36000, "Night Shift, 1 working day"]], closes: new Date("2026-11-04T09:00:00+01:00").getTime(), name: "3 posters A2 — light foam board 5 mm, single sided full color, 3 different files" },
  // Polonia (vip-studio-polonia.html): final prices (no ×1.6), selectable together (body.pl). Pick up Rome Mon 2 Nov, orders close 15:00
  "pol": { label: "Stickers", before: 28400, after: 28400, deadline: 0, closes: new Date("2026-11-02T15:00:00+01:00").getTime(), name: "Stickers — 1 big sticker contour cut (€ 74,00), 2 QR prints (2 × € 30,00), 2 black stickers (2 × € 75,00) — pick up in Rome" },
  "pold": { label: "Door name stickers", before: 2300, after: 2300, deadline: 0, closes: new Date("2026-11-02T15:00:00+01:00").getTime(), name: "Door name stickers — pick up in Rome" },
  "polp": { label: "Print 210x210 cm", before: 9000, after: 9000, deadline: 0, closes: new Date("2026-11-02T15:00:00+01:00").getTime(), name: "Print 210x210 cm — divided in 3 pieces of 70x210 cm — pick up in Rome" },
  "am8": { label: "production 8 working days", before: 54560, after: 54560, deadline: 0, name: "1 table cloth — 487x289,5cm, 100% polyester fabric 235 g/m², single sided full color, production 8 working days" },
  "am4": { label: "production 4 working days", before: 60160, after: 60160, deadline: 0, name: "1 table cloth — 487x289,5cm, 100% polyester fabric 235 g/m², single sided full color, production 4 working days" },
  "am2": { label: "Night Shift, production 2 working days", before: 65600, after: 65600, deadline: 0, name: "1 table cloth — 487x289,5cm, 100% polyester fabric 235 g/m², single sided full color, Night Shift, production 2 working days" }
};
// Rana offer (vip-studio-rana.html): itemised, cents. after = express price from deadline on.
const RANA = {
  roll: { name: "Rollup — 80/85x200cm · Aluminum frame with indestructible synthetic paper · single sided full color", before: 7000, after: null, deadline: new Date("2026-10-29T09:00:00+01:00").getTime(), max: 50 },
  pen70: { name: "70 personalized ballpoint pens — Push-button ballpoint pen with metal clip · plastic barrel, metal button, body and tip · photo print (CMYK) next to the clip, print area 58 x 6 mm · blue ink", before: 25694, after: null, deadline: new Date("2026-11-24T09:00:00+01:00").getTime(), max: 1 },
  pin70: { name: "70 personalized pins — ø 4 cm, full colour print with your artwork", before: 12374, after: 15731, deadline: new Date("2026-11-24T09:00:00+01:00").getTime(), closes: new Date("2026-11-30T09:00:00+01:00").getTime(), max: 1 },
  pin10: { name: "10 personalized pins — ø 4 cm, full colour print with your artwork", before: 5300, after: 8400, deadline: new Date("2026-11-24T09:00:00+01:00").getTime(), closes: new Date("2026-11-30T09:00:00+01:00").getTime(), max: 50 },
  post10: { name: "10 posters — 70 x 100 cm, full colour print with your artwork", before: 11600, after: 15000, deadline: new Date("2026-11-24T09:00:00+01:00").getTime(), closes: new Date("2026-11-30T09:00:00+01:00").getTime(), max: 1 },
  choc50: { name: "50 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls", before: 23041, tiers: [{"q":10,"p":5950,"name":"10 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":50,"p":23041,"name":"50 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":100,"p":39263,"name":"100 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":250,"p":89779,"name":"250 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":500,"p":169227,"name":"500 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":750,"p":241875,"name":"750 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":1000,"p":300298,"name":"1,000 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":2500,"p":707147,"name":"2,500 personalized chocolates — Single chocolate in flowpack · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"}], after: null, deadline: new Date("2026-11-16T09:00:00+01:00").getTime(), max: 1 },
  cbox30: { name: "30 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls", before: 29218, tiers: [{"q":10,"p":11011,"name":"10 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":30,"p":29218,"name":"30 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":60,"p":55585,"name":"60 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":100,"p":89259,"name":"100 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":150,"p":129987,"name":"150 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":200,"p":171318,"name":"200 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":250,"p":210397,"name":"250 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":500,"p":408433,"name":"500 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"},{"q":1000,"p":802907,"name":"1,000 gift boxes, 2 personalized chocolates each — Gift box with 2 chocolates · digital print over the whole surface with your artwork, using food-grade colours subject to strict controls"}], after: null, deadline: new Date("2026-11-16T09:00:00+01:00").getTime(), max: 1 },
  hex: { name: "30 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)", before: 36485, tiers: [{"q":1,"p":7291,"name":"1 hexagonal gift box — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":5,"p":12571,"name":"5 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":10,"p":17246,"name":"10 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":15,"p":21784,"name":"15 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":20,"p":25955,"name":"20 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":25,"p":30275,"name":"25 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":30,"p":36485,"name":"30 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":40,"p":48149,"name":"40 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":50,"p":66933,"name":"50 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":100,"p":75376,"name":"100 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":250,"p":97952,"name":"250 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":500,"p":137466,"name":"500 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":1000,"p":216320,"name":"1,000 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":2500,"p":445707,"name":"2,500 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":5000,"p":814792,"name":"5,000 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":7500,"p":1191280,"name":"7,500 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"},{"q":10000,"p":1575096,"name":"10,000 hexagonal gift boxes — Hexagonal slot-together box, 13 x 4 cm (D x H) · 400gsm SBS board, matte coated outside · full colour print outside (4/0)"}], after: null, deadline: new Date("2026-11-17T09:00:00+01:00").getTime(), max: 1 },
  sq18: { name: "30 gift boxes with lid — Lid and base gift box, 18 x 18 x 18 cm · full colour print on the lid with your artwork", before: 59341, tiers: [{"q":10,"p":23034,"name":"10 gift boxes with lid — Lid and base gift box, 18 x 18 x 18 cm · full colour print on the lid with your artwork"},{"q":20,"p":41968,"name":"20 gift boxes with lid — Lid and base gift box, 18 x 18 x 18 cm · full colour print on the lid with your artwork"},{"q":30,"p":59341,"name":"30 gift boxes with lid — Lid and base gift box, 18 x 18 x 18 cm · full colour print on the lid with your artwork"}], after: null, deadline: new Date("2026-11-19T09:00:00+01:00").getTime(), max: 1 },
  nb: { name: "30 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print", before: 71250, tiers: [{"q":30,"p":71250,"name":"30 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print","a":82200},{"q":50,"p":76000,"name":"50 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print","a":87680}], after: 82200, deadline: new Date("2026-11-17T09:00:00+01:00").getTime(), closes: new Date("2026-11-23T09:00:00+01:00").getTime(), max: 50 },
  nbp: { name: "30 A5 faux-leather and fabric notebooks — DIN A5 notebook · cover: suede-look PU leather with fabric · inside: 192 lined pages · elastic band, pen holder and blue ribbon bookmark · digital print, full colour (4/0)", before: 45600, tiers: [{"q":30,"p":45600,"name":"30 A5 faux-leather and fabric notebooks — DIN A5 notebook · cover: suede-look PU leather with fabric · inside: 192 lined pages · elastic band, pen holder and blue ribbon bookmark · digital print, full colour (4/0)"},{"q":50,"p":48640,"name":"50 A5 faux-leather and fabric notebooks — DIN A5 notebook · cover: suede-look PU leather with fabric · inside: 192 lined pages · elastic band, pen holder and blue ribbon bookmark · digital print, full colour (4/0)"}], after: null, deadline: new Date("2026-11-19T09:00:00+01:00").getTime(), max: 50 },
  shop60: { name: "60 personalized cotton shoppers — Cotton shopper bag, 38 x 42 cm, long handles · natural colour · 1-colour print on one side", before: 36500, after: 36500, deadline: new Date("2026-11-23T09:00:00+01:00").getTime(), closes: new Date("2026-11-27T09:00:00+01:00").getTime(), max: 1 },
  mag15: { name: "15 magazines “From Science to Policy” — A4, 64 pages, perfect bound, cover 170 gsm, inside 130 gsm, Standard, production 7–9 working days, delivery included", before: 23040, tiers: [{"q":1,"p":23040,"name":"15 magazines “From Science to Policy” — A4, 64 pages, perfect bound, cover 170 gsm, inside 130 gsm, Standard, production 7–9 working days, delivery included"},{"q":2,"p":28160,"name":"15 magazines “From Science to Policy” — A4, 64 pages, perfect bound, cover 170 gsm, inside 130 gsm, Express, production 4–5 working days, delivery included"}], max: 1 },
  mag25: { name: "25 magazines “Top 10 Emerging Technologies 2026” — A4, 52 pages, perfect bound, cover 170 gsm, inside 130 gsm, Standard, production 7–9 working days, delivery included", before: 29440, tiers: [{"q":1,"p":29440,"name":"25 magazines “Top 10 Emerging Technologies 2026” — A4, 52 pages, perfect bound, cover 170 gsm, inside 130 gsm, Standard, production 7–9 working days, delivery included"},{"q":2,"p":34560,"name":"25 magazines “Top 10 Emerging Technologies 2026” — A4, 52 pages, perfect bound, cover 170 gsm, inside 130 gsm, Express, production 4–5 working days, delivery included"}], max: 1 },
  mag50: { name: "50 magazines “Frontiers Science House Davos 2026 report” — A4, 92 pages, perfect bound, cover 170 gsm, inside 130 gsm, Standard, production 7–9 working days, delivery included", before: 79840, tiers: [{"q":1,"p":79840,"name":"50 magazines “Frontiers Science House Davos 2026 report” — A4, 92 pages, perfect bound, cover 170 gsm, inside 130 gsm, Standard, production 7–9 working days, delivery included"},{"q":2,"p":92000,"name":"50 magazines “Frontiers Science House Davos 2026 report” — A4, 92 pages, perfect bound, cover 170 gsm, inside 130 gsm, Express, production 4–5 working days, delivery included"}], max: 1 },
  mag25b: { name: "25 magazines “Top 10 Emerging Technologies for Planetary Health 2026” — A4, 52 pages, perfect bound, cover 170 gsm, inside 130 gsm, Standard, production 7–9 working days, delivery included", before: 29440, tiers: [{"q":1,"p":29440,"name":"25 magazines “Top 10 Emerging Technologies for Planetary Health 2026” — A4, 52 pages, perfect bound, cover 170 gsm, inside 130 gsm, Standard, production 7–9 working days, delivery included"},{"q":2,"p":34560,"name":"25 magazines “Top 10 Emerging Technologies for Planetary Health 2026” — A4, 52 pages, perfect bound, cover 170 gsm, inside 130 gsm, Express, production 4–5 working days, delivery included"}], max: 1 },
  nb700: { name: "700 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print, Standard, production 6–8 working days, delivery included", before: 980766, tiers: [{"q":1,"p":980766,"name":"700 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print, Standard, production 6–8 working days, delivery included"},{"q":2,"p":1097350,"name":"700 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print, Express, production 4 working days, delivery included"}], max: 1 },
  nb100: { name: "100 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front in matching colour · digital print, Standard, production 6–8 working days, delivery included", before: 72922, tiers: [{"q": 1, "p": 72922, "name": "100 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front in matching colour · digital print, Standard, production 6–8 working days, delivery included"}, {"q": 2, "p": 86382, "name": "100 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front in matching colour · digital print, Express, production 4 working days, delivery included"}, {"q": 3, "p": 90158, "name": "100 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front in matching colour · digital print, Night Shift, production 1 working day, delivery included"}], max: 1 },
  nbflex100: { name: "A5 flexible cover notebooks (100 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included", before: 40358, tiers: [{"q": 1, "p": 40358, "name": "A5 flexible cover notebooks (100 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}, {"q": 2, "p": 46450, "name": "A5 flexible cover notebooks (100 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Express, production 4 working days, delivery included"}, {"q": 3, "p": 49501, "name": "A5 flexible cover notebooks (125 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}, {"q": 4, "p": 56509, "name": "A5 flexible cover notebooks (125 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Express, production 4 working days, delivery included"}, {"q": 5, "p": 59822, "name": "A5 flexible cover notebooks (150 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}, {"q": 6, "p": 69918, "name": "A5 flexible cover notebooks (150 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Express, production 4 working days, delivery included"}, {"q": 7, "p": 68934, "name": "A5 flexible cover notebooks (175 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}, {"q": 8, "p": 79941, "name": "A5 flexible cover notebooks (175 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Express, production 4 working days, delivery included"}, {"q": 9, "p": 77744, "name": "A5 flexible cover notebooks (200 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}, {"q": 10, "p": 89632, "name": "A5 flexible cover notebooks (200 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Express, production 4 working days, delivery included"}, {"q": 11, "p": 95650, "name": "A5 flexible cover notebooks (250 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}, {"q": 12, "p": 109328, "name": "A5 flexible cover notebooks (250 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Express, production 4 working days, delivery included"}, {"q": 13, "p": 114114, "name": "A5 flexible cover notebooks (300 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}, {"q": 15, "p": 150358, "name": "A5 flexible cover notebooks (400 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}, {"q": 17, "p": 187758, "name": "A5 flexible cover notebooks (500 copies) — A5 (14.8 x 21 cm) · cover: 235 g Chromokarton, full colour print (4/0), matte lamination on the front · inside: 80 g white offset paper, unprinted · square corners, Standard, production 6–8 working days, delivery included"}], max: 1 },
  pin20: { name: "20 personalized pins — ø 2.5 cm, full colour print with your artwork, Standard, production 7–10 working days, delivery included", before: 3205, tiers: [{"q": 1, "p": 3205, "name": "20 personalized pins — ø 2.5 cm, full colour print with your artwork, Standard, production 7–10 working days, delivery included"}, {"q": 2, "p": 5858, "name": "20 personalized pins — ø 2.5 cm, full colour print with your artwork, Express, production 4–5 working days, delivery included"}, {"q": 3, "p": 9538, "name": "20 personalized pins — ø 2.5 cm, full colour print with your artwork, Night Shift, production 1 working day, delivery included"}, {"q": 4, "p": 3488, "name": "20 personalized pins — ø 4 cm, full colour print with your artwork, Standard, production 7–10 working days, delivery included"}, {"q": 5, "p": 6200, "name": "20 personalized pins — ø 4 cm, full colour print with your artwork, Express, production 4–5 working days, delivery included"}, {"q": 6, "p": 10157, "name": "20 personalized pins — ø 4 cm, full colour print with your artwork, Night Shift, production 1 working day, delivery included"}, {"q": 7, "p": 5141, "name": "20 personalized pins — ø 5 cm, full colour print with your artwork, Standard, production 7–10 working days, delivery included"}, {"q": 8, "p": 8184, "name": "20 personalized pins — ø 5 cm, full colour print with your artwork, Express, production 4–5 working days, delivery included"}, {"q": 9, "p": 11542, "name": "20 personalized pins — ø 5 cm, full colour print with your artwork, Night Shift, production 1 working day, delivery included"}], max: 50 },
  pin30: { name: "30 personalized pins — ø 2.5 cm, full colour print with your artwork, Standard, production 7–10 working days, delivery included", before: 5059, tiers: [{"q": 1, "p": 5059, "name": "30 personalized pins — ø 2.5 cm, full colour print with your artwork, Standard, production 7–10 working days, delivery included"}, {"q": 2, "p": 8085, "name": "30 personalized pins — ø 2.5 cm, full colour print with your artwork, Express, production 4–5 working days, delivery included"}, {"q": 3, "p": 12627, "name": "30 personalized pins — ø 2.5 cm, full colour print with your artwork, Night Shift, production 1 working day, delivery included"}, {"q": 4, "p": 5414, "name": "30 personalized pins — ø 4 cm, full colour print with your artwork, Standard, production 7–10 working days, delivery included"}, {"q": 5, "p": 8510, "name": "30 personalized pins — ø 4 cm, full colour print with your artwork, Express, production 4–5 working days, delivery included"}, {"q": 6, "p": 12890, "name": "30 personalized pins — ø 4 cm, full colour print with your artwork, Night Shift, production 1 working day, delivery included"}, {"q": 7, "p": 6438, "name": "30 personalized pins — ø 5 cm, full colour print with your artwork, Standard, production 7–10 working days, delivery included"}, {"q": 8, "p": 9741, "name": "30 personalized pins — ø 5 cm, full colour print with your artwork, Express, production 4–5 working days, delivery included"}, {"q": 9, "p": 13098, "name": "30 personalized pins — ø 5 cm, full colour print with your artwork, Night Shift, production 1 working day, delivery included"}], max: 50 },
  pen700: { name: "100 personalized ballpoint pens — Push-button ballpoint pen with metal clip · plastic barrel, metal button, body and tip · photo print (CMYK) next to the clip, print area 58 x 6 mm · blue ink, Standard, production 7–9 working days, delivery included", before: 16518, tiers: [{"q":1,"p":16518,"name":"100 personalized ballpoint pens — Push-button ballpoint pen with metal clip · plastic barrel, metal button, body and tip · photo print (CMYK) next to the clip, print area 58 x 6 mm · blue ink, Standard, production 7–9 working days, delivery included"},{"q":2,"p":21835,"name":"100 personalized ballpoint pens — Push-button ballpoint pen with metal clip · plastic barrel, metal button, body and tip · photo print (CMYK) next to the clip, print area 58 x 6 mm · blue ink, Express, production 3–4 working days, delivery included"}], max: 1 },
  choc100: { name: "100 personalized chocolate bars — White chocolate bar, individually wrapped · printed packaging, Standard, production 8–11 working days, delivery included", before: 43040, after: null, deadline: new Date("2027-01-05T09:00:00+01:00").getTime(), max: 1 },
  mouse100: { name: "100 personalized mouse pads — Rubber mouse pad · sublimation print, Standard, production 15–17 working days, delivery included", before: 34122, after: null, deadline: new Date("2026-12-24T09:00:00+01:00").getTime(), max: 1 },
  // Constanza 4 (vip-studio-constanza4.html): table calendars, Standard only, files by Thu 7 Jan 2027 09:00. Keep in sync with the page.
  calA5: { name: "A5 table calendars (100 copies) — A5 (14.8 x 21 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white cardboard back (approx. 1 mm), unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included", before: 28896, tiers: [{"q": 1, "p": 28896, "name": "A5 table calendars (100 copies) — A5 (14.8 x 21 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white cardboard back (approx. 1 mm), unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included"}, {"q": 3, "p": 53192, "name": "A5 table calendars (200 copies) — A5 (14.8 x 21 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white cardboard back (approx. 1 mm), unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included"}, {"q": 5, "p": 130157, "name": "A5 table calendars (500 copies) — A5 (14.8 x 21 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white cardboard back (approx. 1 mm), unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included (printed as 2 × 250)"}, {"q": 7, "p": 183349, "name": "A5 table calendars (700 copies) — A5 (14.8 x 21 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white cardboard back (approx. 1 mm), unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included (printed as 2 × 250 + 200)"}], after: null, closes: new Date("2027-01-07T09:00:00+01:00").getTime(), max: 1 },
  calA6: { name: "A6 table calendars (100 copies) — A6 (10.5 x 14.8 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white 300 g back sheet, unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included", before: 23843, tiers: [{"q": 1, "p": 23843, "name": "A6 table calendars (100 copies) — A6 (10.5 x 14.8 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white 300 g back sheet, unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included"}, {"q": 3, "p": 40197, "name": "A6 table calendars (200 copies) — A6 (10.5 x 14.8 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white 300 g back sheet, unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included"}, {"q": 5, "p": 93302, "name": "A6 table calendars (500 copies) — A6 (10.5 x 14.8 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white 300 g back sheet, unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included"}, {"q": 7, "p": 133499, "name": "A6 table calendars (700 copies) — A6 (10.5 x 14.8 cm), portrait · 13 sheets, 170 g matt coated paper, full colour print (4/0) · white 300 g back sheet, unprinted · white Wire-O binding, Standard, production 7–10 working days, delivery included (printed as 500 + 200)"}], after: null, closes: new Date("2027-01-07T09:00:00+01:00").getTime(), max: 1 },
  shop700: { name: "700 personalized cotton shoppers — Cotton shopper bag, 38 x 42 cm, long handles · natural colour · 1-colour print on one side", before: 152040, after: 152040, max: 1 },
  bc250: { name: "6 x 250 business cards — 85x55mm, credit card size · 350gsm · double sided full color in offset", before: 22400, after: 28000, deadline: new Date("2026-10-20T09:00:00+02:00").getTime(), max: 1 },
  bc500: { name: "6 x 500 business cards — 85x55mm, credit card size · 350gsm · double sided full color in offset", before: 25300, after: 29900, deadline: new Date("2026-10-20T09:00:00+02:00").getTime(), max: 1 },
  br25: { name: "2,500 folded brochures — A4, open 63x29.7cm · 250gsm matte · double sided full color Offset", before: 83600, after: 104000, deadline: new Date("2026-10-21T09:00:00+02:00").getTime(), max: 1 },
  br25b: { name: "2,500 folded brochures (2nd design) — A4, open 63x29.7cm · 250gsm matte · double sided full color Offset", before: 83600, after: 104000, deadline: new Date("2026-10-21T09:00:00+02:00").getTime(), max: 1 },
  br50: { name: "5,000 folded brochures — A4, open 63x29.7cm · 250gsm matte · double sided full color Offset", before: 152800, after: 189200, deadline: new Date("2026-10-21T09:00:00+02:00").getTime(), max: 1 },
  env: { name: "2,500 DIN C6 (16,2 x 11,4 cm) envelopes — 80gsm · print full colour", before: 25600, after: null, max: 1 },
  wc: { name: "2.500 white cards A6 (15x10,5 cm) — turnaround time 7 working days", before: 13100, after: 18080, deadline: new Date("2026-10-21T09:00:00+02:00").getTime(), closes: new Date("2026-10-27T09:00:00+01:00").getTime(), max: 1 },
  // Serbia (vip-studio-serbia.html): 300 postcards, Fast Track until Tue 27 Oct 09:00, Night Shift until Thu 29 Oct 09:00
  pc: { name: "300 postcards — 300gsm matte · double sided full color", before: 11200, after: 14880, deadline: new Date("2026-10-27T09:00:00+01:00").getTime(), closes: new Date("2026-10-29T09:00:00+01:00").getTime(), max: 1 },
  pc40: { name: "40 postcards — 300gsm matte · double sided full color", before: 12480, after: 12480, deadline: new Date("2026-10-27T09:00:00+01:00").getTime(), closes: new Date("2026-10-29T09:00:00+01:00").getTime(), max: 1 },
  envg: { name: "2.500 white DIN C6 (16,2 x 11,4 cm) envelopes — glossy gold foil", before: 277700, after: null, max: 1 }
};
const ZONES = {
  rome_s: { label: "Same day Rome South / EUR / Center", amount: 0 },
  rome:   { label: "Same day rest of Rome", amount: 0 },
  it:     { label: "Italy (+1 day)", amount: 0 }
};
// Constanza 3 (vip-studio-constanza3.html) still sells the earlier 100 A5 hardcover notebooks at its own prices; RANA.nb100 is the Constanza 4 version. Keep in sync with the page.
const NB100_C3 = { name: "100 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print, Standard, production 6–8 working days, delivery included", before: 145563, tiers: [{"q":1,"p":145563,"name":"100 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print, Standard, production 6–8 working days, delivery included"},{"q":2,"p":166286,"name":"100 A5 hardcover notebooks — Hardcover notebook, DIN A5 (14.8 x 21 cm), portrait, bound on the left · inside: 100 pages, 80gsm white offset paper, unprinted, PUR perfect binding · cover: 130gsm gloss coated paper on 2.2 mm grey board, full colour print (4/0), matte lamination on the front · elastic band and ribbon bookmark in matching colour · digital print, Express, production 4 working days, delivery included"}], max: 1 };
const SITE = "https://www.italianprintingcompany.com";

// Nexi XPay (Hosted Payment Page). Env vars: NEXI_API_KEY (Nexi back office → Terminals → API KEYS); NEXI_TEST=1 to use the sandbox.
const NEXI_BASE = () => process.env.NEXI_TEST === "1" ? "https://xpaysandbox.nexigroup.com/api/phoenix-0.0/psp/api/v1" : "https://xpay.nexigroup.com/api/phoenix-0.0/psp/api/v1";
// Nexi XPay "Pagamento semplice" (Alias + MAC key). Env vars: NEXI_ALIAS, NEXI_MAC_KEY; NEXI_TEST=1 for the int-ecommerce test environment.
// Nexi needs a POST form, so we return { form: { action, fields } } and the page submits it.
async function nexiSimple(res, lines, ref, email, page) {
  const crypto = require("crypto");
  const total = lines.reduce((t, x) => t + x.amount * (x.quantity || 1), 0);
  const AL = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let rnd = ""; for (let i = 0; i < 6; i++) rnd += AL[Math.floor(Math.random() * AL.length)];
  const codTrans = (ref.replace(/[^A-Za-z0-9]/g, "").slice(0, 20) + rnd).slice(0, 30);
  const importo = String(total), divisa = "EUR";
  // Keep the order server-side: the confirmation email is built from this record, never from the browser.
  if (page !== "vip-studio-test.html") {
    try {
      await require("../lib/nexi").saveOrder(codTrans, { ref, email: email || "", page, total, lines: lines.map(x => ({ name: x.name, amount: x.amount, quantity: x.quantity || 1 })), created: Date.now() });
    } catch (e) {
      console.error("Nexi order not saved:", e);
      return res.status(500).json({ error: "Could not start the Nexi payment" });
    }
  }
  const mac = crypto.createHash("sha1").update("codTrans=" + codTrans + "divisa=" + divisa + "importo=" + importo + process.env.NEXI_MAC_KEY).digest("hex");
  const fields = {
    alias: process.env.NEXI_ALIAS, importo, divisa, codTrans,
    url: `${SITE}/${page}?paid=1&ref=${encodeURIComponent(ref)}&provider=nexi`,
    url_back: `${SITE}/${page}?canceled=1`,
    urlpost: `${SITE}/api/nexi-notify`,
    languageId: "ENG", mac
  };
  if (email) fields.mail = email;
  const action = process.env.NEXI_TEST === "1" ? "https://int-ecommerce.nexi.it/ecomm/ecomm/DispatcherServlet" : "https://ecommerce.nexi.it/ecomm/ecomm/DispatcherServlet";
  return res.status(200).json({ form: { action, fields } });
}
async function nexiCheckout(res, lines, ref, email, page) {
  if (process.env.NEXI_ALIAS && process.env.NEXI_MAC_KEY) return nexiSimple(res, lines, ref, email, page);
  if (!process.env.NEXI_API_KEY) return res.status(500).json({ error: "Nexi is not configured" });
  const total = lines.reduce((t, x) => t + x.amount * (x.quantity || 1), 0);
  const AL = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let rnd = ""; for (let i = 0; i < 6; i++) rnd += AL[Math.floor(Math.random() * AL.length)];
  // orderId: max 18 characters, letters/digits only, new for every payment attempt
  const orderId = (ref.replace(/[^A-Za-z0-9]/g, "").slice(0, 12) + rnd).slice(0, 18);
  const order = {
    orderId, amount: String(total), currency: "EUR", customerId: ref.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 27) || undefined,
    description: lines.map(x => (x.quantity || 1) + "x " + x.name).join("; ").slice(0, 255),
    customField: ref.slice(0, 255)
  };
  if (email) order.customerInfo = { cardHolderEmail: email };
  const back = `${SITE}/${page}?paid=1&ref=${encodeURIComponent(ref)}&session_id=nx_${orderId}`;
  try {
    const r = await fetch(NEXI_BASE() + "/orders/hpp", {
      method: "POST",
      headers: { "X-Api-Key": process.env.NEXI_API_KEY, "Correlation-Id": require("crypto").randomUUID(), "Content-Type": "application/json" },
      body: JSON.stringify({ order, paymentSession: { actionType: "PAY", amount: String(total), language: "eng", resultUrl: back, cancelUrl: `${SITE}/${page}?canceled=1` } })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.hostedPage) {
      console.error("Nexi error:", r.status, JSON.stringify(d.errors || d));
      return res.status(502).json({ error: (d.errors && d.errors[0] && d.errors[0].description) || "Nexi request failed" });
    }
    return res.status(200).json({ url: d.hostedPage });
  } catch (e) {
    console.error("Nexi request failed:", e);
    return res.status(500).json({ error: "Nexi request failed" });
  }
}

// Event backdrop (vip-studio-backdrop.html and the combined luci page): validation and price, shared by both checkouts
function backdropLine(h0, w0, ev0) {
  const bh = Number(h0), bw = Number(w0), ev = ev0 || {};
  if (!Number.isInteger(bh) || !Number.isInteger(bw) || bh < 100 || bh > 400 || bw < 100 || bw > 600) return { err: "Please choose a height of 100–400 cm and a width of 100–600 cm." };
  const isoOk = x => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ""));
  const TM = /^(0[7-9]|1[0-9]|2[0-2]):(00|30)$/;
  const addr = String(ev.addr || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!isoOk(ev.s) || !isoOk(ev.e) || !TM.test(String(ev.st || "")) || !TM.test(String(ev.et || "")) || addr.length < 6) return { err: "Please pick the installation and dismantling days and times, and enter the event address in Rome." };
  const dayMs = iso => { const a = iso.split("-").map(Number); return Date.UTC(a[0], a[1] - 1, a[2]); };
  const isoOf = ms => new Date(ms).toISOString().slice(0, 10);
  const eas = y => { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), dd = ((h + l - 7 * m + 114) % 31) + 1; return Date.UTC(y, mo - 1, dd); };
  const OPEN_DAYS = ["2026-12-06"]; // Sunday opened on request
  const noInst = iso => !OPEN_DAYS.includes(iso) && (new Date(dayMs(iso)).getUTCDay() === 0 || ["01-01","01-06","04-25","05-01","06-02","06-29","08-15","11-01","12-08","12-25","12-26"].includes(iso.slice(5)) || isoOf(eas(+iso.slice(0, 4)) + 86400000) === iso);
  const todayRome = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
  if (dayMs(ev.s) < dayMs(todayRome) + 5 * 86400000 || dayMs(ev.e) < dayMs(ev.s) || dayMs(ev.e) > dayMs(ev.s) + 30 * 86400000 || noInst(ev.s) || noInst(ev.e) || (ev.s === ev.e && ev.et <= ev.st)) return { err: "These installation and dismantling days are not available. Please pick other days." };
  const rawF = (w, h) => w * 0.002 + 29 + ((2 * h + 2 * w) / 100) * 50, baseC = Math.round(126500 * rawF(bw, bh) / rawF(585, 330));
  const fd = iso => iso.slice(8) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4);
  const line =
    { name: ("Event backdrop — " + bw + " × " + bh + " cm, aluminium truss frame and fire-retardant PVC print, installation " + fd(ev.s) + " " + ev.st + ", dismantling " + fd(ev.e) + " " + ev.et + ", " + addr + " (Rome)").slice(0, 250), amount: baseC, quantity: 1 };
  const lbl = ("Event backdrop " + bw + " × " + bh + " cm, installation " + fd(ev.s) + ", dismantling " + fd(ev.e)).slice(0, 490);
  return { line, label: lbl };
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const body = req.body || {};
  const zone = ZONES[body.zone] || ZONES.it;
  let PRODUCTS, label;
  if (Array.isArray(body.sr) && body.sr.length) {
    // Sroman (vip-studio-sroman.html): conference programs, any combination
    PRODUCTS = [];
    for (const k of [...new Set(body.sr)].filter(x => x === "sr10" || x === "srn" || x === "srp" || x === "sra")) {
      const p = PAPERS[k];
      if (p.closes && Date.now() >= p.closes) return res.status(410).json({ error: "This offer has ended. Contact us for a new quote." });
      const t = p.tiers ? p.tiers.find(x => Date.now() < x[0]) : null;
      PRODUCTS.push(t ? { name: p.name + ", " + t[2], amount: t[1], quantity: 1 } : { name: p.name, amount: p.after, quantity: 1 });
    }
    if (!PRODUCTS.length) return res.status(400).json({ error: "No products selected." });
    label = PRODUCTS.map(x => x.name).join("; ").slice(0, 490);
  } else if (Array.isArray(body.pl) && body.pl.length) {
    // Polonia (vip-studio-polonia.html): any combination of pol, pold, polp
    PRODUCTS = [];
    for (const k of [...new Set(body.pl)].filter(x => x === "pol" || x === "pold" || x === "polp")) {
      const p = PAPERS[k];
      if (p.closes && Date.now() >= p.closes) return res.status(410).json({ error: "This offer has ended. Contact us for a new quote." });
      PRODUCTS.push({ name: p.name, amount: p.after, quantity: 1 });
    }
    if (!PRODUCTS.length) return res.status(400).json({ error: "No products selected." });
    label = PRODUCTS.map(x => x.name).join("; ").slice(0, 490);
  } else if (Array.isArray(body.mt) && body.mt.length) {
    // Malta (vip-studio-malta.html): 300 leaflets and/or 500 flyers, each with its own deadline
    PRODUCTS = [];
    for (const k of [...new Set(body.mt)].filter(x => x === "malta" || x === "mtfly")) {
      const p = PAPERS[k];
      if (p.closes && Date.now() >= p.closes) return res.status(410).json({ error: p.label + " is no longer available." });
      PRODUCTS.push({ name: p.name || p.label, amount: p.after, quantity: 1 });
    }
    if (!PRODUCTS.length) return res.status(400).json({ error: "No products selected." });
    label = PRODUCTS.map(x => x.name).join("; ").slice(0, 490);
  } else if (Array.isArray(body.cat) && body.cat.length) {
    // Cat (vip-studio-cat.html): magazines 20/28 pages and stickers 1.000/2.000, any combination
    PRODUCTS = [];
    for (const k of [...new Set(body.cat)].filter(x => x === "cat20" || x === "cat28" || x === "catst" || x === "catst2")) {
      const p = PAPERS[k];
      if (p.closes && Date.now() >= p.closes) return res.status(410).json({ error: "This offer has ended. Contact us for a new quote." });
      PRODUCTS.push({ name: p.name, amount: p.after, quantity: 1 });
    }
    if (!PRODUCTS.length) return res.status(400).json({ error: "No products selected." });
    label = PRODUCTS.map(x => x.name).join("; ").slice(0, 490);
  } else if (body.items && typeof body.items === "object") {
    PRODUCTS = [];
    for (const k of Object.keys(RANA)) {
      const r = k === "nb100" && /vip-studio-constanza3\.html$/.test(String(body.page || "")) ? NB100_C3 : RANA[k], q = Math.max(0, Math.min(r.max, parseInt(body.items[k], 10) || 0));
      if (!q) continue;
      // Constanza 2 (vip-studio-constanza-2.html): delivery Mon 30 Nov, so deadlines one working day earlier
      const c2 = String(body.page || "").includes("vip-studio-constanza-2");
      // Constanza 3 and 4 (vip-studio-constanza3.html, vip-studio-constanza4.html): delivery Thu 21 Jan 2027, same working-day offsets as Constanza 2. Keep in sync with the page.
      const c3 = /vip-studio-constanza[34]/.test(String(body.page || ""));
      const C3 = { roll: { deadline: new Date("2027-01-18T09:00:00+01:00").getTime() }, pin70: { deadline: new Date("2027-01-14T09:00:00+01:00").getTime(), closes: new Date("2027-01-20T09:00:00+01:00").getTime() }, pin10: { deadline: new Date("2027-01-14T09:00:00+01:00").getTime(), closes: new Date("2027-01-20T09:00:00+01:00").getTime() }, shop700: { deadline: new Date("2027-01-14T09:00:00+01:00").getTime(), closes: new Date("2027-01-20T09:00:00+01:00").getTime() }, mag25: { closes: new Date("2027-01-14T09:00:00+01:00").getTime() }, mag25b: { closes: new Date("2027-01-14T09:00:00+01:00").getTime() }, mag50: { closes: new Date("2027-01-14T09:00:00+01:00").getTime() }, mag15: { closes: new Date("2027-01-14T09:00:00+01:00").getTime() }, nb700: { closes: new Date("2027-01-15T09:00:00+01:00").getTime() }, nb100: { closes: new Date(/vip-studio-constanza4/.test(String(body.page || "")) ? "2027-01-20T09:00:00+01:00" : "2027-01-15T09:00:00+01:00").getTime() }, pen700: { closes: new Date("2027-01-15T09:00:00+01:00").getTime() }, pin30: { closes: new Date("2027-01-20T09:00:00+01:00").getTime() }, pin20: { closes: new Date("2027-01-20T09:00:00+01:00").getTime() } };
      const C2 = { roll: { deadline: new Date("2026-11-25T09:00:00+01:00").getTime() }, pin70: { deadline: new Date("2026-11-23T09:00:00+01:00").getTime(), closes: new Date("2026-11-27T09:00:00+01:00").getTime() }, pin10: { deadline: new Date("2026-11-23T09:00:00+01:00").getTime(), closes: new Date("2026-11-27T09:00:00+01:00").getTime() }, post10: { deadline: new Date("2026-11-23T09:00:00+01:00").getTime(), closes: new Date("2026-11-27T09:00:00+01:00").getTime() } };
      const closes = c3 && C3[k] ? (C3[k].closes || null) : c2 && C2[k] && C2[k].closes ? C2[k].closes : r.closes;
      if (closes && Date.now() >= closes) return res.status(410).json({ error: r.name + " is no longer available." });
      const noDl = k === "roll" && /vip-studio-(rollup|luci)/.test(String(body.page || ""));
      const dl = c3 && C3[k] ? C3[k].deadline : c2 && C2[k] ? C2[k].deadline : k === "roll" && /vip-studio-constanza/.test(String(body.page || "")) ? new Date("2026-11-26T09:00:00+01:00").getTime() : r.deadline;
      const amount = !noDl && dl && Date.now() >= dl ? r.after : r.before;
      if (amount == null) return res.status(410).json({ error: r.name + " is no longer available." });
      const tier = r.tiers ? (r.tiers.find(t => t.q === parseInt((body.tiers || {})[k], 10)) || null) : null;
      if (r.tiers && !tier) return res.status(400).json({ error: "Please choose a quantity for " + r.name.split(" — ")[0] + "." });
      if ((k === "pin20" || k === "pin30") && tier) {
        // Pins, delivery Thu 21 Jan 2027 (weekends and holidays not counted): Standard files by Thu 7 Jan 09:00, Express by Thu 14 Jan 09:00, Night Shift by Wed 20 Jan 09:00. Keep in sync with the page.
        const sp = ((tier.q - 1) % 3) + 1, lim = { 1: "2027-01-07", 2: "2027-01-14", 3: "2027-01-20" }[sp];
        if (Date.now() >= new Date(lim + "T09:00:00+01:00").getTime()) return res.status(410).json({ error: (["", "Standard", "Express", "Night Shift"][sp]) + " production for the pins is no longer available." + (sp < 3 ? " Please choose a faster option." : "") });
      }
      if (k === "pen700" && tier && tier.q === 1 && Date.now() >= new Date("2027-01-08T09:00:00+01:00").getTime()) return res.status(410).json({ error: "Standard production for the pens is no longer available. Please choose Express." });
      if (k === "nb100" && tier && tier.q === 3 && Date.now() >= new Date("2027-01-20T09:00:00+01:00").getTime()) return res.status(410).json({ error: "Night Shift production for the notebooks is no longer available." });
      if (k === "nb100" && tier && tier.q === 2 && Date.now() >= new Date("2027-01-15T09:00:00+01:00").getTime()) return res.status(410).json({ error: "Express production for the notebooks is no longer available. Please choose Night Shift." });
      if (k === "nbflex100" && tier && tier.q % 2 === 0 && Date.now() >= new Date("2027-01-15T09:00:00+01:00").getTime()) return res.status(410).json({ error: "Express production for the notebooks is no longer available." });
      if (((k === "nb700" || k === "nb100") && tier && tier.q === 1 || k === "nbflex100" && tier && tier.q % 2 === 1) && Date.now() >= new Date("2027-01-11T09:00:00+01:00").getTime()) return res.status(410).json({ error: "Standard production for the notebooks is no longer available. Please choose Express." });
      if ((k === "mag25" || k === "mag25b" || k === "mag50" || k === "mag15") && tier && tier.q === 1 && Date.now() >= new Date("2027-01-08T09:00:00+01:00").getTime()) return res.status(410).json({ error: "Standard production for the magazines is no longer available. Please choose Express." });
      const tierAmt = tier ? (tier.a != null && !noDl && dl && Date.now() >= dl ? tier.a : tier.p) : amount;
      if (k === "roll" && /vip-studio-(rollup|luci)/.test(String(body.page || ""))) {
        // Luci: volume pricing, all units at the same price: 1-10 at 70, 11-20 at 60, 21+ at 50 (euros, VAT included). Keep in sync with the page.
        PRODUCTS.push({ name: r.name + (q > 20 ? " (21+ units, 50 each)" : q > 10 ? " (11-20 units, 60 each)" : ""), amount: q > 20 ? 5000 : q > 10 ? 6000 : 7000, quantity: q });
        continue;
      }
      PRODUCTS.push({ name: tier ? tier.name : r.name, amount: tierAmt, quantity: q });
    }
    if (parseInt(body.items.fl, 10) > 0) {
      const A4T = { "130": { std: [5589, 7644, 9046, 11062], ft: [11244, 13301, 14701, 16717], ns: [14937, 16994, 18394, 20986] }, "170": { std: [7371, 9475, 11320, 14800], ft: [13026, 15130, 16975, 20455], ns: [16719, 18823, 20668, 24726] }, "250": { std: [5684, 9990, 12221, 15975], ft: [11341, 15645, 17876, 21630], ns: [15034, 19338, 21570, 25901] } };
      const QS4 = [100, 250, 500, 1000], SN4 = { std: "Standard, production 4–6 working days", ft: "Fast Track, production 2 working days", ns: "Night Shift, production 1 working day" };
      const fb = body.flyer || {}, fw = String(fb.w), fs = String(fb.s), fi = QS4.indexOf(parseInt(fb.q, 10));
      if (!A4T[fw] || !A4T[fw][fs] || fi < 0) return res.status(400).json({ error: "Please choose paper, quantity and speed for the flyers." });
      { // delivery must be by Mon 30 Nov 2026: working days from the Rome 09:00 cut-off, +1 safety day (same as the page)
        const pr = {}; new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).formatToParts(new Date()).forEach(x => { pr[x.type] = x.value; });
        const wd = d => { const w = d.getUTCDay(); return w > 0 && w < 6 && d.toISOString().slice(0, 10) !== "2026-12-08"; };
        const add = (d, n) => { d = new Date(d); while (n > 0) { d.setUTCDate(d.getUTCDate() + 1); if (wd(d)) n--; } return d; };
        let st = new Date(Date.UTC(+pr.year, +pr.month - 1, +pr.day)); if (!wd(st) || (+pr.hour % 24) >= 9) st = add(st, 1);
        const n = { std: 7, ft: 3, ns: 2 }[fs];
        if (add(add(st, n - 1), 1).getTime() > Date.UTC(2026, 10, 30)) return res.status(410).json({ error: "This flyer speed can no longer be delivered by 30 November. Please choose a faster option." });
      }
      PRODUCTS.push({ name: String(QS4[fi]).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " flyers — A4, " + fw + "gsm glossy paper, double sided full color, " + SN4[fs], amount: A4T[fw][fs][fi], quantity: 1 });
    }
    let bdLabel = "";
    if (body.bd && /vip-studio-luci/.test(String(body.page || ""))) {
      const bd = backdropLine(body.bd.h, body.bd.w, body.bd.ev);
      if (bd.err) return res.status(400).json({ error: bd.err });
      PRODUCTS.push(bd.line); bdLabel = bd.label;
    }
    if (body.nc && /vip-studio-luci/.test(String(body.page || ""))) {
      // 25 folded name cards for speakers (ISSA), € 36 VAT included. Keep in sync with vip-studio-luci.html
      PRODUCTS.push({ name: "25 × A4 folded name cards for speakers, including ISSA logo and NAME in caps, open size A4, fold on top, closed A5", amount: 3600, quantity: 1 });
    }
    if (body.rs && /vip-studio-luci/.test(String(body.page || ""))) {
      PRODUCTS.push({ name: "25 × A4 folded RESERVED signs for VIPs for front rows in conference, open size A3, fold on top", amount: 5080, quantity: 1 });
    }
    if (body.gd && /vip-studio-luci/.test(String(body.page || ""))) {
      PRODUCTS.push({ name: "50 × name cards for Gala Dinner top tables, folded on top, final size A7", amount: 3700, quantity: 1 });
    }
    if (body.pn && /vip-studio-luci/.test(String(body.page || ""))) {
      PRODUCTS.push({ name: "500 × Pens", amount: 49300, quantity: 1 });
    }
    if (body.np && /vip-studio-luci/.test(String(body.page || ""))) {
      PRODUCTS.push({ name: "500 × Notepads A5, 50 sheets", amount: 49900, quantity: 1 });
    }
    if (body.bp && /vip-studio-luci/.test(String(body.page || ""))) {
      const bpq = parseInt(body.bp, 10);
      if ([200, 250, 300].indexOf(bpq) !== -1) PRODUCTS.push({ name: 'Backpacks for laptop 12", print size 10x12cm, bag size one size adult 31/16/43 cm', amount: 1250, quantity: bpq });
    }
    if (body.db && /vip-studio-luci/.test(String(body.page || ""))) {
      const DBT = { 200: 13100, 250: 15800, 300: 18650 };
      const dbq = parseInt(body.db, 10);
      if (DBT[dbq]) PRODUCTS.push({ name: dbq + " × Delegate badges, size 9x14cm, with lanyard, double sided full colour, no plastic badge holder", amount: DBT[dbq], quantity: 1 });
    }
    if (body.ly && /vip-studio-luci/.test(String(body.page || ""))) {
      const LYT = { 200: 43700, 250: 51500, 300: 58700 };
      const lyq = parseInt(body.ly, 10);
      if (LYT[lyq]) PRODUCTS.push({ name: lyq + " × Lanyards with ISSA logo and up to 2 × sponsor logos", amount: LYT[lyq], quantity: 1 });
    }
    if (body.pg && /vip-studio-luci/.test(String(body.page || ""))) {
      const pgq = parseInt(body.pg, 10);
      if ([200, 250, 300].indexOf(pgq) !== -1) PRODUCTS.push({ name: "Black polo shirts Pegasus with two logos, 8 × 8 cm, left and right on the chest", amount: 912, quantity: pgq });
    }
    if (body.pl && /vip-studio-luci/.test(String(body.page || ""))) {
      const plq = parseInt(body.pl, 10);
      if ([200, 250, 300].indexOf(plq) !== -1) PRODUCTS.push({ name: "Black polo shirts with two logos, 8 × 8 cm, left and right on the chest", amount: 1077, quantity: plq });
    }
    if (body.fp && typeof body.fp === "object" && /vip-studio-luci/.test(String(body.page || ""))) {
      const fpn = Math.max(1, Math.min(20, parseInt(body.fp.n, 10) || 1));
      const fpt = parseInt(body.fp.t, 10) === 5 ? 5 : 10;
      let fpw = Math.max(1, Math.min(290, Math.round(Number(body.fp.w) || 0)));
      let fph = Math.max(1, Math.min(290, Math.round(Number(body.fp.h) || 0)));
      if (Math.min(fpw, fph) > 190 || Number(body.fp.w) < 1 || Number(body.fp.h) < 1) return res.status(400).json({ error: "Forex custom size: maximum size is 190 x 290 cm" });
      const fpa = Math.max(1, (fpw * fph) / 10000);
      const fpCents = Math.round(((fpt === 5 ? 30 : 48) * fpa * fpn + 12) * 1.952 * 100);
      PRODUCTS.push({ name: "Forex custom size " + fpt + " mm, " + fpw + " x " + fph + " cm, " + fpn + " pc (billed " + fpa.toFixed(2) + " m2 each), shipping included", amount: fpCents, quantity: 1 });
    }
    if (body.fx && /vip-studio-luci/.test(String(body.page || ""))) {
      const fxq = Math.max(1, Math.min(20, parseInt(body.fx, 10) || 1));
      PRODUCTS.push({ name: "Forex print, max panel size 190 × 290 cm", amount: 67539, quantity: fxq });
    }
    if (body.fb && /vip-studio-luci/.test(String(body.page || ""))) {
      const fbq = Math.max(1, Math.min(50, parseInt(body.fb, 10) || 1));
      PRODUCTS.push({ name: "Foam board 20x20cm", amount: 3800, quantity: fbq });
    }
    if (body.sd && /vip-studio-luci/.test(String(body.page || ""))) {
      PRODUCTS.push({ name: "125 × name cards for Sponsors Dinner, folded on top, final size A7", amount: 6142, quantity: 1 });
    }
    if (body.hb && /vip-studio-luci/.test(String(body.page || ""))) {
      PRODUCTS.push({ name: "35 × hosted buyers name cards for Meet the Customer Sessions, folded on top, final size A7", amount: 3200, quantity: 1 });
    }
    let xlQty = 0;
    if (body.xl && /vip-studio-(rollup|luci)/.test(String(body.page || ""))) {
      // XXXL roll-up (tipografia.online/prodotto/stampa-roll-up-200-240-200-cm), euros VAT included: with frame, print only (customer changes the banner), print only (we change the banner). Keep in sync with the pages.
      const XLT = { frame: { "200": 38400, "240": 55000 }, diy: { "200": 9400, "240": 11500 }, svc: { "200": 13400, "240": 15500 } };
      const XLD = { frame: "with aluminium frame (pull-out foot) and carry bag", diy: "print only, banner change by the customer", svc: "print only, banner change by us" };
      const xo = String(body.xl.o), xz = String(body.xl.z), xq = parseInt(body.xl.q, 10);
      if (!XLT[xo] || !XLT[xo][xz] || !(xq >= 1 && xq <= 10)) return res.status(400).json({ error: "Please choose version, size and quantity for the XXXL roll-up." });
      PRODUCTS.push({ name: "XXXL roll-up " + xz + " × 200 cm — 4/0 colour on two-layer synthetic paper, " + XLD[xo], amount: XLT[xo][xz], quantity: xq });
      xlQty = xq;
    }
    if (body.bk && /vip-studio-luci/.test(String(body.page || ""))) {
      // Perfect bound book (Flyeralarm brochure with spine, A4, cover 250 g + matt lamination, 104 pages inside 130 g, 4/4): Flyeralarm price excl. VAT x 1.6 x 1.22, cents, delivery included. Keep in sync with vip-studio-luci.html
      const BKT = { "200": { std: 331446, ex: 386008 }, "300": { std: 361791, ex: 424681 } };
      const bq = String(parseInt(body.bk.q, 10)), bs = String(body.bk.s);
      if (!BKT[bq] || !BKT[bq][bs]) return res.status(400).json({ error: "Please choose copies and production time for the book." });
      PRODUCTS.push({ name: bq + " perfect bound books — A4 portrait, cover 250 g matt coated paper with matt lamination on the front, inside 100 pages (104 in total) 130 g matt coated paper, 4/4 colour, " + (bs === "ex" ? "Express, production 3–4 working days" : "Standard, production 6–9 working days") + ", delivery included", amount: BKT[bq][bs], quantity: 1 });
    }
    if (body.bk && /vip-studio-(chirstian|perfect-bound)/.test(String(body.page || ""))) {
      // Perfect bound book A4, soft cover 250 g matt + matt lamination front, inside 135 g matt, 4/4 (Flyeralarm PUR brochure): Flyeralarm price excl. VAT x 1.6 x 1.22, cents, delivery included. Keep in sync with vip-studio-chirstian.html and vip-studio-perfect-bound.html
      const BKC = { "44": { "100": { std: 88931, ex: 99880 }, "150": { std: 109125, ex: 124149 }, "250": { std: 147071, ex: 165891 } }, "60": { "100": { std: 95753, ex: 109443 }, "150": { std: 117397, ex: 133251 }, "250": { std: 160790, ex: 183039 } }, "80": { "100": { std: 102763, ex: 117151 }, "150": { std: 129123, ex: 148204 }, "250": { std: 179055, ex: 205186 } }, "104": { "100": { std: 167683, ex: 190621 }, "150": { std: 252787, ex: 286293 }, "200": { std: 326736, ex: 380638 }, "600": { std: 449762, ex: 535166 } } };
      const DESIGN = null; // cents; null = not offered yet. Keep in sync with DZP in the page
      const bp = String(parseInt(body.bk.p, 10)), bq = String(parseInt(body.bk.q, 10)), bs = String(body.bk.s);
      if (!BKC[bp] || !BKC[bp][bq] || !BKC[bp][bq][bs]) return res.status(400).json({ error: "Please choose pages, copies and production time for the book." });
      if (body.bk.dz && !DESIGN) return res.status(400).json({ error: "This option is not available yet." });
      PRODUCTS.push({ name: bq + " perfect bound books — A4 portrait, soft cover, premium matt cover 250 g matt coated paper with matt lamination on the front, inside " + (parseInt(bp, 10) - 4) + " pages (" + bp + " in total including cover) 135 g matt coated paper, 4/4 colour, " + (bs === "ex" ? "Express, production 8–9 working days" : "Standard, production 11–13 working days") + ", delivery included", amount: BKC[bp][bq][bs], quantity: 1 });
      if (body.bk.dz) PRODUCTS.push({ name: "Complete graphic design and page layout", amount: DESIGN, quantity: 1 });
    }
    if (!PRODUCTS.length) return res.status(400).json({ error: "No products selected." });
    const rq = Math.max(0, Math.min(RANA.roll.max, parseInt(body.items.roll, 10) || 0));
    if (rq > 0 && !body.pickup) PRODUCTS.push({ name: "Rollup delivery — UPS Priority (" + rq + (rq > 1 ? " rollups" : " rollup") + ")", amount: /vip-studio-(rollup|luci)/.test(String(body.page || "")) ? Math.min(12000, rq >= 10 ? 1000 * rq : 2000 + 1500 * (rq - 1)) : /vip-studio-(serbia|rollup|luci|constanza)/.test(String(body.page || "")) ? 2000 + 1500 * (rq - 1) : 2000, quantity: 1 });
    if (xlQty > 0 && !body.pickup) PRODUCTS.push({ name: "XXXL roll-up delivery — UPS Priority Italy", amount: 9900, quantity: 1 });
    label = PRODUCTS.map(x => x.quantity + "x " + x.name).join("; ").slice(0, 490);
  } else if (body.paper === "bc" && Array.isArray(body.bcs) && body.bcs.length && body.bcs.length <= 2) {
    // Business cards (vip-studio-business-cards.html): Strategic Prices (5515), Soft Touch (5517), Embossed (202); euros VAT included, from api/_pricing-data.js. One or two lines per order. Keep in sync with the page.
    const BCD = {"bc":{"f":[{"l":"Landscape 8.5 \u00d7 5.5 cm","q":[250,500,1000,2500,5000,7500,10000,15000,20000,25000,30000],"p":[{"g":300,"t":"300gsm coated paper","std":{"d":[4,6],"p":[37.73,50.0,56.25,68.25,101.09,131.81,160.45,215.43,263.15,324.3,364.98]},"ft":{"d":[2,2],"p":[98.77,107.46,115.31,130.54,163.39,194.12,222.75,277.73,325.48,428.95,469.62]},"ns":{"d":[1,1],"p":[141.58,150.43,164.83,186.74,226.62,257.98,293.58,349.72,404.83,513.04,573.66]}},{"g":400,"t":"400gsm coated paper","std":{"d":[5,7],"p":[52.29,56.8,62.07,75.0,111.05,145.57,178.75,241.31,316.95,389.3,455.72]},"ft":{"d":[2,2],"p":[113.34,117.88,123.12,137.3,173.34,207.86,241.08,303.61,421.64,493.95,560.38]}},{"g":500,"t":"500gsm coated paper","std":{"d":[7,9],"p":[50.85,55.1,61.22,74.1,104.16,133.91,165.67,221.91,279.26,340.38,391.48]}}]},{"l":"Portrait 5.5 \u00d7 8.5 cm","q":[250,500,1000,2500,5000,7500,10000,15000,20000,25000,30000],"p":[{"g":300,"t":"300gsm coated paper","std":{"d":[4,6],"p":[37.73,50.0,56.25,68.25,101.09,131.81,160.45,215.43,263.15,324.3,364.98]},"ft":{"d":[2,2],"p":[98.77,107.46,115.31,130.54,163.39,194.12,222.75,277.73,325.48,428.95,469.62]},"ns":{"d":[1,1],"p":[141.58,150.43,164.83,186.74,226.62,257.98,293.58,349.72,404.83,513.04,573.66]}},{"g":400,"t":"400gsm coated paper","std":{"d":[5,7],"p":[52.29,56.8,62.07,75.0,111.05,145.57,178.75,241.31,316.95,389.3,455.72]},"ft":{"d":[2,2],"p":[113.34,117.88,123.12,137.3,173.34,207.86,241.08,303.61,421.64,493.95,560.38]}},{"g":500,"t":"500gsm coated paper","std":{"d":[7,9],"p":[50.85,55.1,61.22,74.1,104.16,133.91,165.67,221.91,279.26,340.38,391.48]}}]},{"l":"Landscape 9 \u00d7 5 cm","q":[250,500,1000,2500,5000,7500,10000,15000,20000,25000,30000],"p":[{"g":300,"t":"300gsm coated paper","std":{"d":[4,6],"p":[48.7,53.75,57.5,65.0,93.16,122.44,148.09,197.07,236.31,293.16,330.53]},"ft":{"d":[2,2],"p":[109.75,112.75,117.24,126.25,155.47,184.76,210.38,259.38,298.61,397.81,435.17]},"ns":{"d":[1,1],"p":[152.76,155.84,166.77,182.31,218.52,248.41,280.96,330.99,377.4,481.26,538.49]}},{"g":400,"t":"400gsm coated paper","std":{"d":[5,7],"p":[51.59,56.25,60.9,73.25,108.04,141.4,173.41,237.65,312.76,366.05,424.61]}},{"g":500,"t":"500gsm coated paper","std":{"d":[7,9],"p":[50.85,55.1,61.22,74.1,104.16,133.91,165.67,221.91,279.26,340.38,391.48]}}]},{"l":"Portrait 5 \u00d7 9 cm","q":[250,500,1000,2500,5000,7500,10000,15000,20000,25000,30000],"p":[{"g":300,"t":"300gsm coated paper","std":{"d":[4,6],"p":[48.7,53.75,57.5,65.0,93.16,122.44,148.09,197.07,236.31,293.16,330.53]},"ft":{"d":[2,2],"p":[109.75,112.75,117.24,126.25,155.47,184.76,210.38,259.38,298.61,397.81,435.17]},"ns":{"d":[1,1],"p":[152.76,155.84,166.77,182.31,218.52,248.41,280.96,330.99,377.4,481.26,538.49]}},{"g":400,"t":"400gsm coated paper","std":{"d":[5,7],"p":[51.59,56.25,60.9,73.25,108.04,141.4,173.41,237.65,312.76,366.05,424.61]}},{"g":500,"t":"500gsm coated paper","std":{"d":[7,9],"p":[50.85,55.1,61.22,74.1,104.16,133.91,165.67,221.91,279.26,340.38,391.48]}}]},{"l":"Square 5.5 \u00d7 5.5 cm","q":[250,500,1000,2500,5000,7500,10000,15000,20000,25000,30000],"p":[{"g":300,"t":"300gsm coated paper","std":{"d":[4,6],"p":[43.67,51.25,51.25,56.25,72.0,92.35,111.51,146.2,177.44,207.65,230.82]},"ft":{"d":[2,2],"p":[104.72,105.97,107.31,113.77,134.32,154.65,173.8,208.5,239.72,269.94,293.11]},"ns":{"d":[1,1],"p":[147.65,148.91,156.62,169.6,196.94,217.7,243.61,279.04,317.3,348.14,390.89]}},{"g":400,"t":"400gsm coated paper","std":{"d":[5,7],"p":[45.55,51.25,53.75,61.25,82.3,106.82,130.9,178.39,217.89,277.6,315.89]}},{"g":500,"t":"500gsm coated paper","std":{"d":[7,9],"p":[50.85,55.1,61.22,74.1,104.16,133.91,165.67,221.91,279.26,340.38,391.48]}}]}]},"st":{"f":[{"l":"Landscape 8.5 \u00d7 5.5 cm","q":[500,1000,2500,5000,10000,15000,20000],"p":[{"g":300,"t":"300gsm matt coated paper","std":{"d":[5,7],"p":[75.82,97.93,142.01,201.71,326.2,448.81,586.59]}},{"g":400,"t":"400gsm matt coated paper","std":{"d":[5,7],"p":[94.11,123.16,167.4,216.18,341.44,494.01,666.96]}},{"g":500,"t":"500gsm matt coated paper","std":{"d":[7,9],"p":[187.11,266.31,533.12,981.91,1877.74,2802.74,3646.0]}}]},{"l":"Portrait 5.5 \u00d7 8.5 cm","q":[500,1000,2500,5000,10000,15000,20000],"p":[{"g":300,"t":"300gsm matt coated paper","std":{"d":[5,7],"p":[75.82,97.93,142.01,201.71,326.2,448.81,586.59]}},{"g":400,"t":"400gsm matt coated paper","std":{"d":[5,7],"p":[94.11,123.16,167.4,216.18,341.44,494.01,666.96]}},{"g":500,"t":"500gsm matt coated paper","std":{"d":[7,9],"p":[187.11,266.31,533.12,981.91,1877.74,2802.74,3646.0]}}]},{"l":"Landscape 9 \u00d7 5 cm","q":[500,1000,2500,5000,10000,15000,20000],"p":[{"g":300,"t":"300gsm matt coated paper","std":{"d":[5,7],"p":[74.33,95.55,138.03,195.51,320.69,433.55,566.86]}},{"g":400,"t":"400gsm matt coated paper","std":{"d":[5,7],"p":[92.05,119.96,162.5,213.38,330.25,477.51,645.19]}},{"g":500,"t":"500gsm matt coated paper","std":{"d":[7,9],"p":[136.79,197.44,358.31,659.62,1249.25,1830.11,2444.49]}}]},{"l":"Portrait 5 \u00d7 9 cm","q":[500,1000,2500,5000,10000,15000,20000],"p":[{"g":300,"t":"300gsm matt coated paper","std":{"d":[5,7],"p":[74.33,95.55,138.03,195.51,320.69,433.55,566.86]}},{"g":400,"t":"400gsm matt coated paper","std":{"d":[5,7],"p":[92.05,119.96,162.5,213.38,330.25,477.51,645.19]}},{"g":500,"t":"500gsm matt coated paper","std":{"d":[7,9],"p":[136.79,197.44,358.31,659.62,1249.25,1830.11,2444.49]}}]},{"l":"Square 5.5 \u00d7 5.5 cm","q":[500,1000,2500,5000,10000,15000,20000],"p":[{"g":300,"t":"300gsm matt coated paper","std":{"d":[5,7],"p":[61.08,75.55,103.1,146.26,230.79,313.91,379.95]}},{"g":400,"t":"400gsm matt coated paper","std":{"d":[5,7],"p":[74.0,92.88,122.22,159.03,243.74,334.3,433.11]}},{"g":500,"t":"500gsm matt coated paper","std":{"d":[7,9],"p":[187.11,266.31,533.12,981.91,1877.74,2802.74,3646.0]}}]}]},"em":{"f":[{"l":"Landscape 8.5 \u00d7 5.5 cm","q":[100,250,500,1000,2500,5000,7500,10000,15000,20000],"p":[{"g":300,"t":"300gsm matt coated paper","std":{"d":[5,7],"p":[87.97,106.48,136.21,153.09,259.92,417.74,587.62,762.04,1112.67,1456.4]}},{"g":400,"t":"400gsm matt coated paper","std":{"d":[5,7],"p":[92.44,110.22,130.76,177.18,321.29,566.23,807.79,1054.48,1535.36,2039.09]}},{"g":500,"t":"500gsm matt coated paper","std":{"d":[5,7],"p":[102.9,136.56,178.27,274.17,570.37,1071.21,1566.34,2066.32,3062.84,4021.39]}},{"g":350,"t":"350gsm SBS board, matt","std":{"d":[5,7],"p":[93.89,114.86,151.18,194.19,369.42,618.69,887.94,1159.12,1709.1,2257.81]}}]},{"l":"Portrait 5.5 \u00d7 8.5 cm","q":[100,250,500,1000,2500,5000,7500,10000,15000,20000],"p":[{"g":300,"t":"300gsm matt coated paper","std":{"d":[5,7],"p":[87.97,106.48,136.21,153.09,259.92,417.74,587.62,762.04,1112.67,1456.4]}},{"g":400,"t":"400gsm matt coated paper","std":{"d":[5,7],"p":[92.44,110.22,130.76,177.18,321.29,566.23,807.79,1054.48,1535.36,2039.09]}},{"g":500,"t":"500gsm matt coated paper","std":{"d":[5,7],"p":[102.9,136.56,178.27,274.17,570.37,1071.21,1566.34,2066.32,3062.84,4021.39]}},{"g":350,"t":"350gsm SBS board, matt","std":{"d":[5,7],"p":[93.89,114.86,151.18,194.19,369.42,618.69,887.94,1159.12,1709.1,2257.81]}}]},{"l":"Landscape 9 \u00d7 5 cm","q":[250,500,1000,2500,5000,7500,10000],"p":[{"g":350,"t":"350gsm offset paper","std":{"d":[5,7],"p":[115.67,140.15,175.81,289.22,468.47,657.96,876.13]}}]},{"l":"Portrait 5 \u00d7 9 cm","q":[250,500,1000,2500,5000,7500,10000],"p":[{"g":350,"t":"350gsm offset paper","std":{"d":[5,7],"p":[115.67,140.15,175.81,289.22,468.47,657.96,876.13]}}]},{"l":"Square 5.5 \u00d7 5.5 cm","q":[250,500,1000,2500,5000,7500,10000],"p":[{"g":350,"t":"350gsm offset paper","std":{"d":[5,7],"p":[115.67,140.15,175.81,289.22,468.47,657.96,876.13]}}]}]}};
    const SNB0 = { std: "Standard", ft: "Fast Track", ns: "Night Shift" };
    const DESC = { bc: "double sided full color", st: "double sided full color, soft-touch finish", em: "double sided full color, relief (embossed) finish on one side" };
    PRODUCTS = []; const labels = [], seen = {};
    for (const it of body.bcs) {
      const pr = BCD[String(it && it.pr)], fx = parseInt(it && it.f, 10), sp = String(it && it.s), mo = it && it.m == null ? 1 : parseInt(it.m, 10);
      const fo = pr && pr.f[fx], po = fo && fo.p.find(x => x.g === parseInt(it.w, 10)), qx = fo ? fo.q.indexOf(parseInt(it.q, 10)) : -1;
      if (!po || !po[sp] || qx < 0 || !(po[sp].p[qx] > 0) || seen[it.pr] || !(mo >= 1 && mo <= 10)) return res.status(400).json({ error: "Please choose size, quantity, paper and speed." });
      seen[it.pr] = 1;
      const qn = String(fo.q[qx]).replace(/\B(?=(\d{3})+(?!\d))/g, "."), dd = po[sp].d;
      const sn = SNB0[sp] + ", production " + (dd[0] === dd[1] ? dd[0] + " working day" + (dd[0] > 1 ? "s" : "") : dd[0] + "–" + dd[1] + " working days");
      // Motives: the 1st motive at full price, every further motive at 90% of it (same quantity per motive). Keep in sync with the page (MOT).
      const c1 = Math.round(po[sp].p[qx] * 100), cents = c1 + (mo - 1) * Math.round(c1 * 0.9);
      PRODUCTS.push({ name: qn + " business cards" + (mo > 1 ? " × " + mo + " motives" : "") + " — " + fo.l + ", " + po.t + ", " + DESC[it.pr] + ", " + sn, amount: cents, quantity: 1 });
      labels.push(qn + " business cards" + (mo > 1 ? " × " + mo + " motives" : "") + ", " + po.g + "gsm, " + SNB0[sp]);
    }
    if (!PRODUCTS.length) return res.status(400).json({ error: "No products selected." });
    label = labels.join("; ").slice(0, 490);
  } else if (body.paper === "backdrop") {
    const bd = backdropLine(body.h, body.w, body.ev);
    if (bd.err) return res.status(400).json({ error: bd.err });
    PRODUCTS = [bd.line];
    label = bd.label;
  } else if (body.paper === "photobook") {
    // Photobook A4 portrait hardcover, 60 or 100 pages in total (vip-studio-photobook.html): Flyeralarm price IVA escl. × 1.6 × 1.22, cents, 1–6 copies (60 pages) / 1–7 copies (100 pages). Keep in sync with the page.
    const PB = {"60": {"std": [6254, 11509, 14035, 16284, 18571, 20961, null], "ft": [11394, 16651, 19174, 21425, 23713, 26102, null]}, "100": {"std": [7312, 14162, 17408, 21191, 24166, 27597, 31244], "ft": [12454, 19303, 22550, 26332, 29305, 32739, 36424]}};
    const SNPB = { std: "Standard, production 8–11 working days", ft: "Fast Track, production 5–6 working days" };
    const pq = parseInt(body.q, 10), ps = String(body.s), pw = String(body.w);
    if (!PB[pw] || !PB[pw][ps] || !(pq >= 1 && pq <= 7) || PB[pw][ps][pq - 1] == null) return res.status(400).json({ error: "Please choose pages, quantity and speed for the photobook." });
    PRODUCTS = [{ name: pq + (pq === 1 ? " photobook" : " photobooks") + " — A4 portrait hardcover, " + pw + " pages in total (cover 130gsm glossy, matte lamination front, 4/0; inside " + (parseInt(pw, 10) - 4) + " pages 190gsm matte photo paper, 4/4; endpapers 140gsm white offset; glued binding), " + SNPB[ps], amount: PB[pw][ps][pq - 1], quantity: 1 }];
    label = pq + " photobook" + (pq === 1 ? "" : "s") + ", A4 hardcover " + pw + " pages, " + SNPB[ps].split(",")[0];
  } else if (body.paper === "a6f") {
    // A6 flyers 100.000 / 900.000 (500.000+400.000) / 1.800.000 (3×500.000+300.000), 130gsm (vip-studio-a6-flyers.html): Flyeralarm price IVA escl. × 1.6 × 1.22, cents. Keep in sync with the page.
    const A6 = {"130": {"std": [131940, 1117928, 2225212], "ft": [161253, null, null], "ns": [185951, null, null]}};
    const QS6 = [100000, 900000, 1800000], SN6 = { std: "Standard, production 4–6 working days", ft: "Fast Track, production 2 working days", ns: "Night Shift, production 1 working day" };
    const w6 = String(body.w), s6 = String(body.s), i6 = QS6.indexOf(parseInt(body.q, 10));
    if (!A6[w6] || !A6[w6][s6] || i6 < 0 || A6[w6][s6][i6] == null) return res.status(400).json({ error: "Please choose quantity and speed for the flyers." });
    const n6 = String(QS6[i6]).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    PRODUCTS = [{ name: n6 + " flyers — A6, " + w6 + "gsm glossy paper, double sided full color, " + SN6[s6], amount: A6[w6][s6][i6], quantity: 1 }];
    label = n6 + " A6 flyers, " + w6 + "gsm glossy, " + SN6[s6].split(",")[0];
  } else if (body.paper === "a4f") {
    // Flyers A5 + A4 (vip-studio-flyers.html): Flyeralarm price IVA escl. × 1.6 × 1.22, cents. Rolling 09:00 cut-off, never closes. Keep in sync with the page.
    const A4F = {"130": {"std": [5589, 7644, 9046, 11062, 18089, 29774, 41521, 51308, 73577], "ft": [11244, 13301, 14701, 16717, 23861, 39469, 55140, 64925, 95045], "ns": [14937, 16994, 18394, 20986, 28708, 45124, 61025, 71389, 101969]}, "170": {"std": [7371, 9475, 11320, 14800, 23844, 39819, 57170, 74131, 105976], "ft": [13026, 15130, 16975, 20455, 29614, 49514, 70789, 91674, 131366], "ns": [16719, 18823, 20668, 24726, null, null, null, null, null]}, "250": {"std": [5684, 9990, 12221, 15975, null, null, null, null, null], "ft": [11341, 15645, 17876, 21630, null, null, null, null, null], "ns": [15034, 19338, 21570, 25901, null, null, null, null, null]}};
    const QS = [100, 250, 500, 1000, 2500, 5000, 7500, 10000, 15000], SN = { std: "Standard, production 4–6 working days", ft: "Fast Track, production 2 working days", ns: "Night Shift, production 1 working day" };
    // A5 (130gsm only): Flyeralarm net 20.88/26.32/30.25/35.76 (std), 49.85/55.29/59.22/64.73 (ft), 68.77/74.21/78.14/86.61 (ns) × 1.6 × 1.22. Either or both sizes can be ordered. Keep in sync with the page.
    const A5F = {"130": {std: [4076, 5138, 5905, 6980, 10474, 15077, 23200, 27472, 38827], ft: [9731, 10793, 11560, 12635, 16245, 20847, 32895, 37168, 52446], ns: [13424, 14486, 15253, 16906, 21093, 26272, 38550, 43399, 58909]}, "170": {std: [5347, 5762, 6768, 8745, 14226, 21759, 30344, 37578, 53795], ft: [11001, 11417, 12423, 14402, 19996, 27531, 40039, 47274, 67414], ns: [14695, 15110, 16116, 18671, null, null, null, null, null]}, "250": {std: [4318, 5958, 7121, 9161, 14892, 26571, 36239, 43619, 63241], ft: [9975, 11612, 12776, 14816, 20664, 36264, 45934, 57237, 80784], ns: [13668, 15306, 16469, 19087, 25511, 41919, 51589, 63700, 87477]}};
    const QS5 = [100, 250, 500, 1000, 2500, 5000, 7500, 10000, 15000];
    PRODUCTS = []; const lab = [];
    for (const [sz, kw, kq, ks] of [["A5", "w5", "q5", "s5"], ["A4", "w", "q", "s"]]) {
      if (body[kq] == null && body[kw] == null && body[ks] == null) continue;
      const w = String(body[kw]), sp = String(body[ks]), qi = (sz === "A5" ? QS5 : QS).indexOf(parseInt(body[kq], 10));
      const TB = sz === "A5" ? A5F : A4F;
      if (!TB[w] || !TB[w][sp] || qi < 0 || parseInt(body[kq], 10) < 250 || TB[w][sp][qi] == null) return res.status(400).json({ error: "Please choose quantity, paper and speed." });
      const qn = String((sz === "A5" ? QS5 : QS)[qi]).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
      PRODUCTS.push({ name: qn + " flyers — " + sz + ", " + w + "gsm glossy paper, double sided full color, " + SN[sp], amount: TB[w][sp][qi], quantity: 1 });
      lab.push(qn + " " + sz + " flyers, " + w + "gsm glossy, " + SN[sp].split(",")[0]);
    }
    if (!PRODUCTS.length) return res.status(400).json({ error: "Please choose quantity, paper and speed." });
    label = lab.join("; ");
  } else {
    const paper = PAPERS[body.paper] || (/^ms[0-9]$/.test(body.paper) ? PAPERS.am8 : PAPERS["170"]);
    if (paper.closes && Date.now() >= paper.closes) return res.status(410).json({ error: "This offer has ended. Contact us for a new quote." });
    const amount = Date.now() < (paper.deadline || DEADLINE) ? paper.before : paper.after;
    if (amount == null) return res.status(410).json({ error: paper.label + " is no longer available at this price." });
    PRODUCTS = [{ name: paper.name || "2.000 bifold, 4 pages — A3 folded to A4, " + paper.label + ", double sided full color offset", amount }];
    label = paper.label;
    if (/^[rq](170|250)g?$/.test(body.paper)) { const fq = Math.max(1, Math.min(10, parseInt(body.files, 10) || 1)); PRODUCTS[0].quantity = fq; label = fq + (fq > 1 ? " files" : " file") + " × " + (body.paper[0] === "q" ? "2.000" : "1.000") + " bifold, " + paper.label; }
    if (/^(am|ms)[0-9]$/.test(body.paper)) {
      const q = Math.max(1, Math.min(20, parseInt(body.qty, 10) || 1));
      // Amanda mesh banner, cents (×1.6 applied). Keep in sync with vip-studio-amanda.html
      const MESH = { ms7: { amount: 30966, name: "Mesh banner — 487x359,5cm, mesh 260 g/m², single sided full color, production 7 working days" }, ms4: { amount: 35611, name: "Mesh banner — 487x359,5cm, mesh 260 g/m², single sided full color, Fast Track, production 4 working days" } };
      const tc = PRODUCTS[0]; tc.quantity = q; tc.name = tc.name.replace(/^1 table cloth/, "Table cloth");
      PRODUCTS = MESH[body.paper] ? [{ name: MESH[body.paper].name, amount: MESH[body.paper].amount, quantity: q }] : [tc];
      label = PRODUCTS.map(x => x.quantity + "x " + x.name).join("; ").slice(0, 490);
    }
    if (/^(am|ms)[0-9]$/.test(body.paper)) PRODUCTS.push(body.ship === "ovn" ? { name: "UPS overnight shipping (1 working day)", amount: 9900, quantity: 1 } : { name: "UPS standard shipping (2–3 working days)", amount: 5500, quantity: 1 });
    if (body.paper === "a0") { const aq = Math.max(1, Math.min(50, parseInt(body.qty, 10) || 1)); PRODUCTS[0].quantity = aq; label = aq + "x A0 poster, 180gsm"; PRODUCTS.push({ name: "UPS shipping", amount: 2000, quantity: 1 }); }
    if (/^pst[27]b?$/.test(body.paper)) { const pq = Math.max(1, Math.min(20, parseInt(body.qty, 10) || 1)); PRODUCTS[0].quantity = pq; label = pq + "x 50 A2 posters, " + paper.label; }
    if (body.paper === "photoposter" || body.paper === "photopostermatt") { const xq = Math.max(1, Math.min(20, parseInt(body.qty, 10) || 1)); PRODUCTS[0].quantity = xq; label = xq + "x photo poster 60 x 90 cm" + (body.paper === "photopostermatt" ? ", matt lamination" : ""); }
    if (body.paper === "rodolfo") { const rq = Math.max(1, Math.min(20, parseInt(body.qty, 10) || 1)); PRODUCTS[0].quantity = rq; label = rq + "x photobook A4, 52 pages"; }
    if (body.paper === "sarah") { const sq = Math.max(1, Math.min(20, parseInt(body.qty, 10) || 1)); PRODUCTS[0].quantity = sq; label = sq + "x fabric banner 12 x 4 ft"; }
    if (body.paper === "mk") PRODUCTS.push({ name: "UPS shipping to Madrid", amount: 5600, quantity: 1 });
  }
  const ref = String(body.ref || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 20);
  const email = String(body.email || "").slice(0, 200);
  const page = /^vip-studio[a-z0-9-]*\.html$/.test(String(body.page || "")) ? body.page : "vip-studio.html";

  if (body.provider === "nexi") return nexiCheckout(res, zone.amount > 0 ? PRODUCTS.concat([{ name: "Shipping — " + zone.label, amount: zone.amount, quantity: 1 }]) : PRODUCTS, ref, email, page);

  const p = new URLSearchParams();
  p.append("mode", "payment");
  PRODUCTS.forEach((prod, i) => {
    p.append(`line_items[${i}][price_data][currency]`, "eur");
    p.append(`line_items[${i}][price_data][product_data][name]`, prod.name);
    p.append(`line_items[${i}][price_data][unit_amount]`, String(prod.amount));
    p.append(`line_items[${i}][quantity]`, String(prod.quantity || 1));
  });
  const si = PRODUCTS.length;
  if (zone.amount > 0) {
  p.append(`line_items[${si}][price_data][currency]`, "eur");
  p.append(`line_items[${si}][price_data][product_data][name]`, "Shipping — " + zone.label);
  p.append(`line_items[${si}][price_data][unit_amount]`, String(zone.amount));
  p.append(`line_items[${si}][quantity]`, "1");
  }
  p.append("success_url", `${SITE}/${page}?paid=1&ref=${encodeURIComponent(ref)}&session_id={CHECKOUT_SESSION_ID}`);
  p.append("cancel_url", `${SITE}/${page}?canceled=1`);
  p.append("client_reference_id", ref);
  if (email) p.append("customer_email", email);
  p.append("metadata[reference]", ref);
  p.append("metadata[paper]", label);
  if ((body.paper === "a4f" || body.paper === "photobook" || body.paper === "a6f") && body.eta) p.append("metadata[delivery]", String(body.eta).slice(0, 200));

  try {
    const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: p.toString()
    });
    const session = await r.json();
    if (session.error) {
      console.error("Stripe error:", session.error.type, session.error.message);
      return res.status(502).json({ error: session.error.message });
    }
    return res.status(200).json({ url: session.url });
  } catch (e) {
    return res.status(500).json({ error: "Stripe request failed" });
  }
};

module.exports.PAPERS = PAPERS;
module.exports.RANA = RANA;
module.exports.DEADLINE = DEADLINE;
