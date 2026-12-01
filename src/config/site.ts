/** Site-wide settings. Social links render only when a URL is filled in. */
export const site = {
	name: 'VisualizeX',
	tagline: 'Your Ultimate Source for Data Visualizations',
	social: {
		facebook: '',
		instagram: '',
		twitter: '',
	},
	/** Waitlist POST endpoint (Formspree-style). Baked in at build time. */
	waitlistEndpoint: process.env.NEXT_PUBLIC_WAITLIST_ENDPOINT ?? '',
};
