/** Small landscape for the NorthTrail case studies. Decorative, no remote assets. */
export function Campsite() {
  return (
    <svg aria-hidden="true" viewBox="0 0 520 168" preserveAspectRatio="xMaxYMax slice"
      className="pointer-events-none absolute right-0 bottom-0 h-full w-[48%] [mask-image:linear-gradient(to_right,transparent,#000_40%)] max-sm:h-20 max-sm:w-60 max-sm:[mask-image:linear-gradient(to_bottom,transparent,#000_32%)]">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#b3dcff" />
          <stop offset=".75" stopColor="#ffefd3" />
        </linearGradient>
        <linearGradient id="haze">
          <stop stopColor="#eaf4ff" /><stop offset=".46" stopColor="#eaf4ff" stopOpacity="0" />
        </linearGradient>
        <path id="pine" d="M0 0l-6 17 3-1-7 14 5-2-9 17 12-2v8h4v-8l12 2-9-17 5 2-7-14 3 1z" />
      </defs>
      <path fill="url(#sky)" d="M0 0h520v168H0z" />
      <circle cx="365" cy="54" r="28" fill="#fff8d5" />
      <path fill="#fff" opacity=".65" d="M86 44l63-4 27 4 57 2H91zM387 27l55-5 14 2 30 3zM275 62l57-4 60 4z" />
      <path fill="#96bfdf" d="M0 96l105-42 27 11 33-13 78 15 62-21 33 27 27-7 16 5 56-29 24 9 59-33v108H0z" />
      <path fill="#659ac7" d="M0 116l145-51 31 4 38-30 12 2 26-23 32 34 14-4 48 44 36 20 138-42v57H0z"/>
      <path fill="#3b73ad" d="M252 18l10 37-6 6 38 24-18 2 39 25 69 2-38-22-48-44-14 4z"/>
      <path fill="#f7fcff" d="M178 69l36-30 12 2 26-23 32 34 14-4 19 18-19-10-8 7-14-10-2 8-22-32-14 22 3-10-22 23 7-16-12-2z" />
      <path fill="#417fac" d="M0 73l83-20 62 38 31-7 78 32 92-18 52-18 29-20 26 6 67-33v100H0z" />
      <path fill="#21608a" d="M0 93l94-12 68 14 31 11 86 12 124-20 74-29 43 5v59H0z"/>
      <path fill="#8dc9df" d="M0 117h520v51H0z"/>
      <path stroke="#e1f6ff" strokeWidth="2" d="M178 132h85m-22-6h39m-59 17h85m-18-12h37m-68 20h74m-113 10h38"/>
      <path fill="#174768" d="M243 168l64-20 65-14 46-17 102-24v75z"/>
      <g fill="#174768">
        {[ [310,115,.36], [322,103,.6], [338,89,.87], [350,108,.55], [451,70,1.1], [490,47,1.52], [516,63,1.32] ].map(([x,y,s]) =>
          <use key={x} href="#pine" transform={`translate(${x} ${y}) scale(${s})`} />)}
      </g>
      <path fill="#0d3353" d="M294 168l83-24 52-8 91-28v60z" />
      <path stroke="#d7e7ec" d="M347 149l39-50m73 36-28-39" />
      <path fill="#f49333" d="M351 146l36-48 43-3 31 41-72 13z"/>
      <path fill="#ffcf68" d="M351 146l36-48 17 50z"/>
      <path fill="#924635" d="M365 147l22-40 9 40z"/>
      <path fill="#542e39" d="M374 147l13-40-1 40z"/>
      <path fill="none" stroke="#ffe49a" strokeWidth="2" d="M352 146q19-41 35-48l43-3q16 7 31 41M387 98q13 12 17 50"/>
      <g fill="#0b2b43"><use href="#pine" transform="translate(476 61) scale(1.85)" /><use href="#pine" transform="translate(509 87) scale(1.4)" /></g>
      <path fill="url(#haze)" d="M0 0h520v168H0z" />
    </svg>
  );
}
