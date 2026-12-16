import { useEffect, useState } from 'react';

/** Simple mode is the default for normal students: Chat + Documents only.
 *  Advanced mode reveals Research/Search/Analytics/Experiment/Evaluation. */
export const isAdvanced = () => localStorage.getItem('documind-advanced') === '1';

export function setAdvanced(on: boolean) {
  localStorage.setItem('documind-advanced', on ? '1' : '0');
  window.dispatchEvent(new Event('documind-advanced-changed'));
}

export function useAdvanced(): [boolean, (on: boolean) => void] {
  const [advanced, setState] = useState(isAdvanced);
  useEffect(() => {
    const sync = () => setState(isAdvanced());
    window.addEventListener('documind-advanced-changed', sync);
    return () => window.removeEventListener('documind-advanced-changed', sync);
  }, []);
  return [advanced, (on: boolean) => { setAdvanced(on); setState(on); }];
}
