/** Current deploy's build ID; open tabs compare it against their own bundle's. */
export const dynamic = 'force-static'
export const GET = () => Response.json({ buildId: process.env.NEXT_PUBLIC_BUILD_ID })
