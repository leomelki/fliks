import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateLoader, provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { LibraryWatchComponent } from './library-watch';
import { LibraryDetailState } from './library-detail.state';
import { ConfirmationService } from '../../../../core/services/confirmation.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ImportsApiService } from '../../../../core/services/api/imports-api.service';
import {
  LibrariesApiService,
  Library,
  LibraryWatch,
} from '../../../../core/services/api/libraries-api.service';

function setup(lib: Partial<Library>, watch: LibraryWatch, orphans = 0, confirmed = true) {
  const updates: unknown[] = [];
  const confirms: string[] = [];
  let removalsConfirmed = 0;
  const base = { id: 3, watchMode: 'off', watchPollSeconds: 300, watchSettleSeconds: 60, ...lib } as Library;
  const api = {
    watch: () => Promise.resolve(watch),
    confirmWatch: () => {
      removalsConfirmed++;
      return Promise.resolve();
    },
    update: (_id: number, body: Record<string, unknown>) => {
      updates.push(body);
      Object.assign(base, body);
      return Promise.resolve({});
    },
    get: () => Promise.resolve({ ...base }),
  };
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideTranslateService({
        lang: 'en',
        loader: { provide: TranslateLoader, useValue: { getTranslation: () => of({}) } },
      }),
      { provide: LibrariesApiService, useValue: api },
      { provide: ImportsApiService, useValue: { scanOrphans: () => Promise.resolve({ orphanCount: orphans }) } },
      {
        provide: ConfirmationService,
        useValue: { confirm: (o: { message: string }) => (confirms.push(o.message), Promise.resolve(confirmed)) },
      },
      { provide: ToastService, useValue: { success: () => undefined } },
      LibraryDetailState,
    ],
  });
  TestBed.inject(LibraryDetailState).library.set(base);
  const cmp = TestBed.runInInjectionContext(() => new LibraryWatchComponent());
  cmp.ngOnInit();
  return { cmp, updates, confirms, removals: () => removalsConfirmed };
}

const EMPTY: LibraryWatch = { mode: 'off', userId: null, folders: [] };

describe('LibraryWatchComponent', () => {
  it('asks with the orphan count before switching on, and saves on yes', async () => {
    const { cmp, updates, confirms } = setup({}, EMPTY, 4);
    cmp.setMode('auto');
    await cmp.apply();
    expect(confirms).toEqual(['settings.watch.confirm_on_orphans_other']);
    expect(updates).toEqual([{ watchMode: 'auto', watchPollSeconds: 300, watchSettleSeconds: 60 }]);
  });

  it('saves nothing when the switch-on is declined', async () => {
    const { cmp, updates } = setup({}, EMPTY, 2, false);
    cmp.setMode('polling');
    await cmp.apply();
    expect(updates).toEqual([]);
  });

  it('does not ask again when the watch is already on', async () => {
    const { cmp, updates, confirms } = setup({ watchMode: 'auto' }, EMPTY);
    cmp.setMode('polling');
    await cmp.apply();
    expect(confirms).toEqual([]);
    expect(updates.length).toBe(1);
  });

  it('refuses a poll interval under 60 s and a settle delay out of range', () => {
    const { cmp } = setup({ watchMode: 'auto' }, EMPTY);
    cmp.poll.set('30');
    expect(cmp.pollValid()).toBe(false);
    cmp.settle.set('5');
    expect(cmp.settleValid()).toBe(false);
    cmp.poll.set('60');
    cmp.settle.set('3600');
    expect(cmp.pollValid() && cmp.settleValid()).toBe(true);
  });

  it('lists the folders in attention and confirms the removals', async () => {
    const watch: LibraryWatch = {
      mode: 'auto',
      userId: 1,
      folders: [
        { folderId: 1, path: '/a', detector: 'polling', pending: 0, lastWalkMs: 5 },
        { folderId: 2, path: '/b', detector: 'attention', pending: 0, lastWalkMs: 5, attention: { removals: ['x', 'y'] } },
      ],
    };
    const { cmp, removals } = setup({ watchMode: 'auto' }, watch);
    await Promise.resolve();
    await Promise.resolve();
    expect(cmp.attention().map((f) => f.folderId)).toEqual([2]);
    expect(cmp.removalCount(watch.folders[1].attention!.removals)).toBe(2);
    await cmp.confirmRemovals();
    expect(removals()).toBe(1);
  });
});
