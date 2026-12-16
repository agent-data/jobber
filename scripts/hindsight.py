"""Run native Hindsight with credential-safe embedded PostgreSQL diagnostics."""

import logging
import re

from hindsight_api.utils import mask_network_location


POSTGRES_URI = re.compile(r"postgres(?:ql)?://[^\s]+")


def mask_postgres_credentials(record):
    message = record.getMessage()
    masked = POSTGRES_URI.sub(lambda match: mask_network_location(match.group()), message)
    if masked != message:
        record.msg = masked
        record.args = ()
    return True


# Native logging setup replaces root handlers. The source logger's filter survives
# that setup and runs before the event reaches any handler.
logging.getLogger("hindsight_api.pg0").addFilter(mask_postgres_credentials)

if __name__ == "__main__":
    from hindsight_api.main import main

    main()
