/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { STATUS_TEXT, statusText } from '../../src/components/AnswerStatus';
import { ApiError, askQuestion, type FetchLike } from '../../src/lib/api-client';

afterEach(cleanup);

const okFetch = (answer: string): FetchLike =>
  vi.fn(() => Promise.resolve(Response.json({ source: 'ai', answer })));

describe('askQuestion', () => {
  it('posts JSON to /api/ask and returns the answer', async () => {
    const fetchFn = okFetch('Hello');
    await expect(askQuestion('Hi?', fetchFn)).resolves.toEqual({ source: 'ai', answer: 'Hello' });
    expect(fetchFn).toHaveBeenCalledWith('/api/ask', expect.objectContaining({ method: 'POST' }));
  });

  it('throws ApiError on a non-2xx status', async () => {
    const fetchFn: FetchLike = () => Promise.resolve(new Response('', { status: 429 }));
    await expect(askQuestion('Hi?', fetchFn)).rejects.toMatchObject({ status: 429 });
    await expect(askQuestion('Hi?', fetchFn)).rejects.toBeInstanceOf(ApiError);
  });

  it('uses the browser fetch by default', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ answer: 'x' }));
    await askQuestion('Hi?');
    expect(spy).toHaveBeenCalledOnce();
  });
});

describe('statusText', () => {
  it('maps every state to its message', () => {
    expect(statusText({ status: 'idle' })).toBe('');
    expect(statusText({ status: 'loading' })).toBe(STATUS_TEXT.loading);
    expect(statusText({ status: 'error' })).toBe(STATUS_TEXT.error);
    expect(statusText({ status: 'done', answer: 'A' })).toBe('A');
  });
});

describe('<App />', () => {
  it('renders the heading and a labelled input', () => {
    render(<App fetchFn={okFetch('unused')} />);
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.getByLabelText('Your question')).toBeTruthy();
  });

  it('asks a question and announces the answer', async () => {
    render(<App fetchFn={okFetch('Forty-two.')} />);
    await userEvent.type(screen.getByLabelText('Your question'), '  What is it?  ');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Forty-two.')).toBeTruthy();
  });

  it('shows the error message when the request fails', async () => {
    const failing: FetchLike = () => Promise.reject(new Error('offline'));
    render(<App fetchFn={failing} />);
    await userEvent.type(screen.getByLabelText('Your question'), 'Hi');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText(STATUS_TEXT.error)).toBeTruthy();
  });

  it('ignores a whitespace-only question', async () => {
    const fetchFn = okFetch('never');
    render(<App fetchFn={fetchFn} />);
    const input = screen.getByLabelText('Your question');
    await userEvent.type(input, '   ');
    input.closest('form')?.requestSubmit();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
