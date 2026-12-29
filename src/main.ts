import { save } from './download.ts';
import { localDay } from './rules.ts';
import { isSafari } from './sheet.ts';
import { mount } from './view.ts';

mount(document.body, {
  safari: isSafari(navigator.userAgent),
  today: () => localDay(new Date()),
  save,
  print: () => window.print(),
});
