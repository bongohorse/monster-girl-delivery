import { AudioService } from '../audio/AudioService';
import { FlightTuningConfig } from '../config/FlightTuningConfig';
import { RunMotionConfig } from '../config/RunMotionConfig';
import { InputService } from '../input/InputService';
import { SaveManager } from '../persistence/SaveManager';
import { Haptics } from './Haptics';
import { LifecycleService } from './LifecycleService';
import { TimeService } from './TimeService';

export interface AppServices {
  audio: AudioService;
  haptics: Haptics;
  flightTuning: FlightTuningConfig;
  input: InputService;
  lifecycle: LifecycleService;
  runMotion: RunMotionConfig;
  save: SaveManager;
  time: TimeService;
}

export const createAppServices = (): AppServices => {
  const time = new TimeService();
  const input = new InputService();

  return {
    audio: new AudioService(),
    haptics: new Haptics(),
    flightTuning: new FlightTuningConfig(),
    runMotion: new RunMotionConfig(),
    time,
    input,
    lifecycle: new LifecycleService(time, input),
    save: new SaveManager(),
  };
};
