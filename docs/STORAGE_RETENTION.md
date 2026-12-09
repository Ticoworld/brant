# Brant storage retention

Keep the active checkout, its served Next.js build, and one verified fallback. Use the checkout's existing build directories for repeat builds. Keep disposable acceptance chains under one dedicated `TRADE_GATE2_CHAIN_ROOT` outside the checkout.

After a successful qualification, retain the source commit, commands, dependency hashes, receipts, and diagnostic evidence. Once the fixture node is stopped and the retained evidence is verified, retire its disposable database and superseded build caches. Keep a failed run's chain when reproducing the failure still depends on it.

Keep deployed binaries, pinned rebuild inputs, environment configuration, databases, authenticated checkpoints, and independent recovery evidence. Before retiring a checkout or backup, verify that the remote or a retained archive covers its relevant refs and inspect local changes and untracked files. Review available space before starting a build or a fresh chain.
