import { TestBed } from '@angular/core/testing';
import { GanttConfigService } from '@worktile/gantt';
import { GANTT_ITALIANO } from './gantt.locale';

describe('gantt.locale', () => {
  it('usa l\'italiano nelle intestazioni (non il cinese di default della libreria)', () => {
    TestBed.configureTestingModule({ providers: [...GANTT_ITALIANO, GanttConfigService] });
    const config = TestBed.inject(GanttConfigService);
    expect(config.getDateLocale().code).toBe('it');
    expect(config.getViewsLocale()['month'].label).toBe('Mesi');
  });
});
