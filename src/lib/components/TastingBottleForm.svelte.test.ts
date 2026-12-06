import { describe, test, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import type { SubmitFunction } from '@sveltejs/kit';
import type { ResolvedPathname } from '$app/types';

// enhance is replaced so the submit callbacks can be driven directly – the
// real one would need a running SvelteKit client for update()/invalidateAll().
// Kept per form action: the card of a further bottle has a remove form, too.
const captured = vi.hoisted(() => ({ submit: {} as Record<string, SubmitFunction> }));
vi.mock('$app/forms', () => ({
	enhance: (form: HTMLFormElement, submit: SubmitFunction) => {
		captured.submit[form.getAttribute('action')!] = submit;
		return { destroy() {} };
	}
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

import { invalidateAll } from '$app/navigation';
import TastingBottleForm from './TastingBottleForm.svelte';
import { confirmDialog } from './confirmDialogStore.svelte';
import { toast } from './toastStore.svelte';

const saved = {
	alias: 'Nebel',
	distillery: 'Ardbeg',
	bottler: null,
	bottling: 'Uigeadail',
	age: null,
	whiskybaseUrl: 'https://www.whiskybase.com/whiskies/whisky/1',
	smoke: 5,
	cask: 3,
	abv: 54.2,
	value: 4
};

beforeEach(() => {
	for (const t of [...toast.toasts]) toast.dismiss(t.id);
	vi.clearAllMocks();
	captured.submit = {};
});

async function runSubmit(result: Record<string, unknown>, action = '?/save') {
	const update = vi.fn(async () => {});
	const formElement = document.querySelector<HTMLFormElement>(`form[action="${action}"]`)!;
	const after = await captured.submit[action]({
		formElement
	} as unknown as Parameters<SubmitFunction>[0]);
	await (after as (opts: unknown) => Promise<void>)({ result, update, formElement });
	return update;
}

function chooseFile(file: File) {
	const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
	const transfer = new DataTransfer();
	transfer.items.add(file);
	input.files = transfer.files;
	input.dispatchEvent(new Event('change', { bubbles: true }));
	return input;
}

describe('TastingBottleForm', () => {
	test('renders an empty card for a new bottle', async () => {
		render(TastingBottleForm, { slot: 2, bottle: null });

		await expect.element(page.getByRole('form', { name: 'Flasche 2' })).toBeVisible();
		await expect.element(page.getByLabelText('Synonym *')).toHaveValue('');
		await expect.element(page.getByLabelText('Alkohol in % *')).toHaveValue(null);
		await expect.element(page.getByRole('slider', { name: 'Rauch *' })).toHaveValue('0');
		await expect.element(page.getByRole('button', { name: 'Flasche 2 speichern' })).toBeVisible();
	});

	test('fills the card with the saved bottle', async () => {
		render(TastingBottleForm, { slot: 1, bottle: saved });

		await expect.element(page.getByLabelText('Synonym *')).toHaveValue('Nebel');
		await expect.element(page.getByLabelText('Distillery *')).toHaveValue('Ardbeg');
		await expect.element(page.getByLabelText('Abfüller')).toHaveValue('');
		await expect.element(page.getByLabelText('Abfüllung')).toHaveValue('Uigeadail');
		await expect.element(page.getByLabelText('Alkohol in % *')).toHaveValue(54.2);
		await expect.element(page.getByLabelText('Whiskybase-Link')).toHaveValue(saved.whiskybaseUrl);
		await expect.element(page.getByRole('slider', { name: 'Fass *' })).toHaveValue('3');
	});

	test('takes a bottling of up to 120 characters', async () => {
		render(TastingBottleForm, { slot: 1, bottle: null });
		await expect.element(page.getByLabelText('Abfüllung')).toHaveAttribute('maxlength', '120');
	});

	test('explains the fields right at the field instead of a tooltip', async () => {
		render(TastingBottleForm, { slot: 1, bottle: null });

		await expect
			.element(page.getByText('Leer lassen, wenn der Whisky keine Altersangabe hat (NAS).'))
			.toBeVisible();
		await expect.element(page.getByText('Leer lassen bei Originalabfüllung.')).toBeVisible();
		await expect
			.element(page.getByText('0 = ungetorft, 1–3 = rauchig, 4–5 = stark rauchig'))
			.toBeVisible();
		await expect
			.element(page.getByText('0 = Alltagsflasche, 5 = Highlight des Abends'))
			.toBeVisible();
	});

	test('explains the distillery field: the distillery only, a brand into the bottling', async () => {
		render(TastingBottleForm, { slot: 1, bottle: null });

		await expect
			.element(page.getByLabelText('Distillery *'))
			.toHaveAccessibleDescription(
				'Nur die Destillerie, eine Marke gehört an den Anfang der Abfüllung. Beispiel „Bruichladdich Port Charlotte Islay Barley 10y“: Destillerie „Bruichladdich“, Abfüllung „Port Charlotte Islay Barley“, Alter 10.'
			);
	});

	test('offers matching distilleries from three characters on, any name stays possible', async () => {
		render(TastingBottleForm, {
			slot: 2,
			bottle: null,
			distilleryNames: ['Ardbeg', 'Ardmore', 'Bruichladdich', 'Glenardie']
		});
		const field = page.getByLabelText('Distillery *');
		await expect.element(field).toHaveAttribute('list', 'b2-distillery-options');
		const options = () =>
			[...document.querySelectorAll('#b2-distillery-options option')].map(
				(o) => (o as HTMLOptionElement).value
			);

		expect(options()).toEqual([]);
		await field.fill('ar');
		expect(options()).toEqual([]);
		// Ignoring case, only from the start of the name.
		await field.fill('ARD');
		await expect.poll(options).toEqual(['Ardbeg', 'Ardmore']);
		await field.fill('ardb');
		await expect.poll(options).toEqual(['Ardbeg']);
		await field.fill('Stoisha');
		await expect.poll(options).toEqual([]);
		await expect.element(field).toHaveValue('Stoisha');
	});

	test('shows the current slider value', async () => {
		render(TastingBottleForm, { slot: 1, bottle: saved });
		const slider = page.getByRole('slider', { name: 'Kaliber *' });
		// Trailing whitespace: the smoke output's group label sits in an #if behind the digit.
		const output = page.getByRole('status').filter({ hasText: /^\d\s*$/ });
		await expect.element(slider).toHaveValue('4');

		(slider.element() as HTMLInputElement).value = '1';
		slider.element().dispatchEvent(new Event('input', { bubbles: true }));

		await expect.poll(() => output.elements().map((o) => o.textContent?.trim())).toContain('1');
	});

	test('shows the smoke group the smoke value lands in', async () => {
		render(TastingBottleForm, { slot: 1, bottle: saved });
		const slider = page.getByRole('slider', { name: 'Rauch *' });
		const output = page.getByRole('status').filter({ hasText: /ungetorft|rauchig/ });
		await expect.element(output).toHaveTextContent('5 · stark rauchig');

		for (const [value, text] of [
			['4', '4 · stark rauchig'],
			['3', '3 · rauchig'],
			['1', '1 · rauchig'],
			['0', '0 · ungetorft']
		]) {
			(slider.element() as HTMLInputElement).value = value;
			slider.element().dispatchEvent(new Event('input', { bubbles: true }));
			await expect.element(output).toHaveTextContent(text);
		}
	});

	test('shows field errors and keeps the sent values', async () => {
		render(TastingBottleForm, {
			slot: 1,
			bottle: saved,
			result: {
				values: { ...saved, alias: 'Blume', abv: '80', whiskybaseUrl: 'https://evil.example' },
				fieldErrors: {
					alias: 'taken',
					abv: 'invalid',
					whiskybaseUrl: 'invalid',
					distillery: 'required'
				}
			} as never
		});

		await expect.element(page.getByLabelText('Synonym *')).toHaveValue('Blume');
		await expect.element(page.getByText(/Schon vergeben/)).toBeVisible();
		await expect
			.element(page.getByText('35 bis 75 %, höchstens eine Nachkommastelle'))
			.toBeVisible();
		await expect.element(page.getByText('Nur https-Links auf whiskybase.com')).toBeVisible();
		await expect.element(page.getByText('Pflichtfeld')).toBeVisible();
	});

	test('confirms a successful save and keeps the form filled', async () => {
		render(TastingBottleForm, { slot: 2, bottle: null });

		const update = await runSubmit({ type: 'success', status: 200, data: { saved: true } });

		expect(update).toHaveBeenCalledWith({ reset: false });
		expect(toast.toasts.map((t) => [t.variant, t.message])).toContainEqual([
			'success',
			'Flasche 2 gespeichert.'
		]);
		expect(invalidateAll).not.toHaveBeenCalled();
	});

	test('reloads the page once the entry phase has ended', async () => {
		render(TastingBottleForm, { slot: 1, bottle: saved });

		await runSubmit({ type: 'failure', status: 422, data: { reload: true } });

		expect(invalidateAll).toHaveBeenCalledOnce();
		expect(toast.toasts.filter((t) => t.variant === 'success')).toHaveLength(0);
	});

	test('keeps the page as it is on other failures', async () => {
		render(TastingBottleForm, { slot: 1, bottle: saved });

		await runSubmit({ type: 'failure', status: 429, data: { userMessage: 'Zu viele' } });

		expect(invalidateAll).not.toHaveBeenCalled();
	});

	describe('presentation upload', () => {
		test('offers an optional file field and sends the form as multipart', async () => {
			render(TastingBottleForm, { slot: 1, bottle: null });

			await expect.element(page.getByLabelText('Präsentation')).toHaveAttribute('type', 'file');
			await expect
				.element(page.getByRole('form', { name: 'Flasche 1' }))
				.toHaveAttribute('enctype', 'multipart/form-data');
			await expect.element(page.getByText(/höchstens 30 MB/)).toBeVisible();
			expect(
				page.getByRole('checkbox', { name: 'Präsentation entfernen' }).elements()
			).toHaveLength(0);
		});

		const deck = { bottleId: 'b1', name: 'Ardbeg.pptx' };
		const presentationHref = (bottleId: string) =>
			`/tasting/fluffy-otter/presentation/${bottleId}` as ResolvedPathname;

		test('shows an uploaded presentation and offers to remove it', async () => {
			render(TastingBottleForm, { slot: 1, bottle: { ...saved, presentation: deck } });

			await expect.element(page.getByText('Hochgeladen: Ardbeg.pptx')).toBeVisible();
			await expect
				.element(page.getByRole('checkbox', { name: 'Präsentation entfernen' }))
				.not.toBeChecked();
			// Without a download route only the name.
			expect(page.getByRole('link').elements()).toHaveLength(0);
		});

		test('lets the owner download the uploaded presentation', async () => {
			render(TastingBottleForm, {
				slot: 1,
				bottle: { ...saved, presentation: deck },
				presentationHref
			});

			const link = page.getByRole('link', { name: 'Ardbeg.pptx' });
			await expect.element(link).toHaveAttribute('href', '/tasting/fluffy-otter/presentation/b1');
			await expect.element(link).toHaveAttribute('download');
			await expect.element(page.getByText(/schon vorher herunterladen/)).toBeVisible();
		});

		test('says a newly picked file only replaces the uploaded one once saved', async () => {
			render(TastingBottleForm, {
				slot: 1,
				bottle: { ...saved, presentation: deck },
				presentationHref
			});
			const hint = page.getByText(
				'Die neue Datei ersetzt die hochgeladene erst mit „Flasche 1 speichern“.'
			);
			expect(hint.elements()).toHaveLength(0);

			chooseFile(new File([new Uint8Array(10)], 'Ardbeg-v2.pptx'));
			await expect.element(hint).toBeVisible();
			// The link keeps serving the saved version.
			await expect
				.element(page.getByRole('link', { name: 'Ardbeg.pptx' }))
				.toHaveAttribute('href', '/tasting/fluffy-otter/presentation/b1');

			await runSubmit({ type: 'success', status: 200, data: { saved: true } });
			await expect.element(hint).not.toBeInTheDocument();
		});

		test('gives no replace hint without an uploaded presentation', async () => {
			render(TastingBottleForm, { slot: 1, bottle: saved, presentationHref });

			chooseFile(new File([new Uint8Array(10)], 'deck.pptx'));
			await expect.element(page.getByLabelText('Präsentation')).toBeVisible();
			expect(page.getByText(/Die neue Datei ersetzt/).elements()).toHaveLength(0);
		});

		test('refuses a file above 30 MB already in the browser', async () => {
			render(TastingBottleForm, { slot: 1, bottle: null });

			const tooLarge = chooseFile(new File([new Uint8Array(30 * 1024 * 1024 + 1)], 'big.pptx'));
			expect(tooLarge.validationMessage).toBe('Die Datei ist größer als 30 MB.');

			const fine = chooseFile(new File([new Uint8Array(10)], 'small.pptx'));
			expect(fine.validationMessage).toBe('');
		});

		test('shows the server-side refusal at the field', async () => {
			render(TastingBottleForm, {
				slot: 1,
				bottle: null,
				result: { values: {}, fieldErrors: { presentation: 'invalid' } }
			});
			await expect
				.element(page.getByText('Höchstens 30 MB und ein Dateiname mit höchstens 255 Zeichen'))
				.toBeVisible();
		});

		test('shows the upload in progress and clears the file once saved', async () => {
			render(TastingBottleForm, { slot: 1, bottle: null });
			const input = chooseFile(new File([new Uint8Array(10)], 'deck.pptx'));

			const formElement = document.querySelector<HTMLFormElement>('form[action="?/save"]')!;
			const after = await captured.submit['?/save']({
				formElement
			} as unknown as Parameters<SubmitFunction>[0]);
			const button = page.getByRole('button', { name: 'Wird gespeichert …' });
			await expect.element(button).toBeDisabled();

			await (after as (opts: unknown) => Promise<void>)({
				result: { type: 'success', status: 200, data: { saved: true } },
				update: vi.fn(async () => {}),
				formElement
			});
			await expect.element(page.getByRole('button', { name: 'Flasche 1 speichern' })).toBeEnabled();
			expect(input.files).toHaveLength(0);
		});
	});

	describe('removing a further bottle', () => {
		let requestSubmit: MockInstance<HTMLFormElement['requestSubmit']>;
		const ticks = () => new Promise((resolve) => setTimeout(resolve));

		beforeEach(() => {
			// The mocked enhance doesn't catch the submit, a real one would navigate.
			requestSubmit = vi
				.spyOn(HTMLFormElement.prototype, 'requestSubmit')
				.mockImplementation(() => {});
		});

		afterEach(() => {
			requestSubmit.mockRestore();
			if (confirmDialog.request) confirmDialog.cancel();
		});

		test.each([1, 2])('offers no removal for slot %s', async (slot) => {
			render(TastingBottleForm, { slot, bottle: saved });

			await expect.element(page.getByRole('heading', { name: `Flasche ${slot}` })).toBeVisible();
			expect(page.getByRole('button', { name: /entfernen/i }).elements()).toHaveLength(0);
			expect(document.querySelector('form[action="?/remove"]')).toBeNull();
		});

		test('hides an unsaved card right away, without asking', async () => {
			const onremove = vi.fn();
			render(TastingBottleForm, { slot: 3, bottle: null, onremove });

			await page.getByRole('button', { name: 'Flasche 3 entfernen' }).click();

			expect(onremove).toHaveBeenCalledWith(3);
			expect(confirmDialog.request).toBeNull();
			expect(requestSubmit).not.toHaveBeenCalled();
		});

		test('asks before removing a saved bottle and sends nothing when cancelled', async () => {
			const onremove = vi.fn();
			render(TastingBottleForm, { slot: 3, bottle: saved, onremove });

			await page.getByRole('button', { name: 'Flasche 3 entfernen' }).click();
			expect(confirmDialog.request).toMatchObject({
				message: 'Flasche 3 entfernen? Synonym, Angaben und Präsentation werden gelöscht.',
				variant: 'danger',
				confirmLabel: 'Entfernen'
			});
			confirmDialog.cancel();
			await ticks();

			expect(requestSubmit).not.toHaveBeenCalled();
			expect(onremove).not.toHaveBeenCalled();
		});

		test('sends the remove form for its slot once confirmed', async () => {
			render(TastingBottleForm, { slot: 5, bottle: saved });

			await page.getByRole('button', { name: 'Flasche 5 entfernen' }).click();
			confirmDialog.confirm();
			await ticks();

			const removeForm = document.querySelector<HTMLFormElement>('form[action="?/remove"]')!;
			expect(requestSubmit).toHaveBeenCalledOnce();
			expect(requestSubmit.mock.contexts[0]).toBe(removeForm);
			expect(new FormData(removeForm).get('slot')).toBe('5');
		});

		test('confirms the removal and hides the card', async () => {
			const onremove = vi.fn();
			render(TastingBottleForm, { slot: 4, bottle: saved, onremove });

			const update = await runSubmit(
				{ type: 'success', status: 200, data: { removed: true } },
				'?/remove'
			);

			expect(update).toHaveBeenCalledWith({ reset: false });
			expect(toast.toasts.map((t) => [t.variant, t.message])).toContainEqual([
				'success',
				'Flasche 4 entfernt.'
			]);
			expect(onremove).toHaveBeenCalledWith(4);
			expect(invalidateAll).not.toHaveBeenCalled();
		});

		test('reloads the page once the entry phase has ended', async () => {
			const onremove = vi.fn();
			render(TastingBottleForm, { slot: 3, bottle: saved, onremove });

			await runSubmit({ type: 'failure', status: 422, data: { reload: true } }, '?/remove');

			expect(invalidateAll).toHaveBeenCalledOnce();
			expect(onremove).not.toHaveBeenCalled();
			expect(toast.toasts.filter((t) => t.variant === 'success')).toHaveLength(0);
		});

		test('keeps the card on other failures', async () => {
			const onremove = vi.fn();
			render(TastingBottleForm, { slot: 3, bottle: saved, onremove });

			await runSubmit(
				{ type: 'failure', status: 429, data: { userMessage: 'Zu viele' } },
				'?/remove'
			);

			expect(invalidateAll).not.toHaveBeenCalled();
			expect(onremove).not.toHaveBeenCalled();
		});
	});
});
