/** This page's own address on claude.ai. Leave it empty to hide the button for the phone. */
export const LINK = 'https://claude.ai/artifact/ENwfygqnYj4Xv8LMzpCgTx'

/**
 * What the code for the phone says. An iPhone opens claude.ai/artifact links in the Claude app, and a page can't use the
 * camera in there. With this ending, the link opens in the browser instead. That's the first rule on claude.ai's own list
 * for iPhones: https://claude.ai/.well-known/apple-app-site-association
 */
export const PHONE_LINK = `${LINK}#no_universal_links`
