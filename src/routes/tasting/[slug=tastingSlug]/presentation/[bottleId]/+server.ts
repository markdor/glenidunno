import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireUser } from '$lib/server/authGuards';
import { db } from '$lib/server/db';
import { presentationResponse } from '$lib/server/tastingMedia';
import { findParticipant, getPresentationDownload } from '$lib/server/tastings';

// Like the participant page, the participant comes from the slug plus the
// logged-in user. During entry only the owner gets the own file (to check the
// upload); someone else's bottle during entry, another tasting's bottle, no
// presentation or someone who doesn't take part: always the same 404.
export const GET: RequestHandler = async ({ locals, params }) => {
	const user = requireUser(locals);
	const participant = findParticipant(db, params.slug, user.id);
	const presentation = participant
		? getPresentationDownload(db, participant, params.bottleId)
		: null;
	const response = presentation ? await presentationResponse(presentation) : null;
	if (!response) error(404, 'Not found');
	return response;
};
