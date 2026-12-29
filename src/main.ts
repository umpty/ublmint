import { save } from './download.ts';
import { localDay } from './rules.ts';
import { mount } from './view.ts';

mount(document.body, {
  today: () => localDay(new Date()),
  save,
  print: () => window.print(),
});
