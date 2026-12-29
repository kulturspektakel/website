import {useEffect, useState} from 'react';

// Parses the `step` search param of a multi-step form. Step 0 is omitted from
// the URL, so anything that isn't a positive integer means the first step.
export function parseStep(value: unknown) {
  const step = Number(value);
  return Number.isInteger(step) && step > 0 ? step : undefined;
}

// Keeps the current step of a multi-step form in the URL (`?step=`), so the
// browser back button moves between steps instead of leaving the form, and
// the router scrolls to the top on every step change.
//
// Form values only live in memory, so a step can only be shown once the user
// reached it in this session. Landing on a later step (reload, shared link)
// falls back to the furthest step reached and corrects the URL.
export function useFormStep(
  requestedStep: number,
  setUrlStep: (step: number, options?: {replace?: boolean}) => void,
) {
  const [reachedStep, setReachedStep] = useState(0);
  const step = Math.min(requestedStep, reachedStep);

  useEffect(() => {
    if (requestedStep !== step) {
      setUrlStep(step, {replace: true});
    }
  }, [requestedStep, step]);

  return {
    step,
    goToStep: (nextStep: number) => {
      setReachedStep((reached) => Math.max(reached, nextStep));
      setUrlStep(nextStep);
    },
    // Every step after the first was pushed by goToStep, so going back is a
    // history pop. Pushing the previous step instead would let the browser
    // back button jump forward again.
    goBack: () => window.history.back(),
  };
}
