<?php

namespace App\Services;

use DomainException;

final class PageHomeRevisionException extends DomainException
{
    public function __construct(
        string $errorCode,
        public readonly array $details
    ) {
        parent::__construct($errorCode);
    }
}
