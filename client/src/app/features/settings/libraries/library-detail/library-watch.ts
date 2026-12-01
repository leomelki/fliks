import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TranslatePluralPipe, translatePlural } from '../../../../core/pipes/translate-plural.pipe';
import { ConfirmationService } from '../../../../core/services/confirmation.service';
import { ToastService } from '../../../../core/services/toast.service';
import {
  LibrariesApiService,
  LibraryWatch,
  WatchMode,
} from '../../../../core/services/api/libraries-api.service';
import { ImportsApiService } from '../../../../core/services/api/imports-api.service';
import { SelectFieldComponent } from '../../../../shared/components/forms/select-field/select-field';
import { InputFieldComponent } from '../../../../shared/components/forms/input-field/input-field';
import { LibraryDetailState } from './library-detail.state';

const MODES: WatchMode[] = ['off', 'auto', 'notifications', 'polling'];
export const MIN_POLL_SECONDS = 60;
export const SETTLE_RANGE = [10, 3600] as const;

@Component({
  selector: 'app-library-watch',
  imports: [TranslatePipe, TranslatePluralPipe, SelectFieldComponent, InputFieldComponent],
  templateUrl: './library-watch.html',
})
export class LibraryWatchComponent implements OnInit {
  private readonly api = inject(LibrariesApiService);
  private readonly imports = inject(ImportsApiService);
  private readonly confirmation = inject(ConfirmationService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  readonly state = inject(LibraryDetailState);

  readonly modes = MODES;
  readonly mode = signal<WatchMode>('off');
  readonly poll = signal('');
  readonly settle = signal('');
  readonly status = signal<LibraryWatch | null>(null);
  readonly busy = signal(false);

  readonly pollValid = computed(() => Number(this.poll()) >= MIN_POLL_SECONDS);
  readonly settleValid = computed(() => {
    const n = Number(this.settle());
    return n >= SETTLE_RANGE[0] && n <= SETTLE_RANGE[1];
  });
  readonly dirty = computed(() => {
    const lib = this.state.library();
    return (
      !!lib &&
      (lib.watchMode !== this.mode() ||
        lib.watchPollSeconds !== Number(this.poll()) ||
        lib.watchSettleSeconds !== Number(this.settle()))
    );
  });
  readonly attention = computed(() => this.status()?.folders.filter((f) => f.attention) ?? []);

  ngOnInit() {
    this.hydrate();
    void this.loadStatus();
  }

  private hydrate() {
    const lib = this.state.library();
    if (!lib) return;
    this.mode.set(lib.watchMode);
    this.poll.set(String(lib.watchPollSeconds));
    this.settle.set(String(lib.watchSettleSeconds));
  }

  private async loadStatus() {
    const lib = this.state.library();
    if (!lib || lib.watchMode === 'off') {
      this.status.set(null);
      return;
    }
    try {
      this.status.set(await this.api.watch(lib.id));
    } catch {
      this.status.set(null);
    }
  }

  setMode(value: string) {
    this.mode.set(value as WatchMode);
  }

  /** The folder's orphans are imported once the watch runs: say how many, and ask. */
  private async confirmSwitchOn(libraryId: number): Promise<boolean> {
    let count = 0;
    try {
      count = (await this.imports.scanOrphans(libraryId)).orphanCount;
    } catch {
      // The count is informative: the switch-on stays possible without it.
    }
    const key = count > 0 ? 'settings.watch.confirm_on_orphans' : 'settings.watch.confirm_on';
    return this.confirmation.confirm({
      title: this.translate.instant('settings.watch.confirm_on_title'),
      message:
        count > 0 ? translatePlural(this.translate, key, count) : this.translate.instant(key),
    });
  }

  async apply() {
    const lib = this.state.library();
    if (!lib || !this.pollValid() || !this.settleValid()) return;
    this.busy.set(true);
    try {
      if (lib.watchMode === 'off' && this.mode() !== 'off' && !(await this.confirmSwitchOn(lib.id))) return;
      await this.api.update(lib.id, {
        watchMode: this.mode(),
        watchPollSeconds: Number(this.poll()),
        watchSettleSeconds: Number(this.settle()),
      });
      this.state.library.set(await this.api.get(lib.id));
      this.hydrate();
      this.toast.success(this.translate.instant('settings.libraries.saved'));
    } catch {
      // The global interceptor toasts the reason; the draft stays for a retry.
      return;
    } finally {
      this.busy.set(false);
    }
    await this.loadStatus();
  }

  async confirmRemovals() {
    const lib = this.state.library();
    if (!lib) return;
    this.busy.set(true);
    try {
      await this.api.confirmWatch(lib.id);
      this.toast.success(this.translate.instant('settings.watch.confirmed'));
    } catch {
      return;
    } finally {
      this.busy.set(false);
    }
    await this.loadStatus();
  }

  removals(list: string[] | number): string[] {
    return Array.isArray(list) ? list : [];
  }

  removalCount(list: string[] | number): number {
    return Array.isArray(list) ? list.length : list;
  }
}
