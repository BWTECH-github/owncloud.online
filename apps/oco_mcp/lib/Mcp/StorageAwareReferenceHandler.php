<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 */
namespace OCA\OcoMcp\Mcp;

use Mcp\Capability\Registry\ElementReference;
use Mcp\Capability\Registry\ReferenceHandlerInterface;
use Mcp\Capability\Registry\ToolReference;
use Mcp\Exception\ResourceReadException;
use Mcp\Exception\ToolCallException;
use OCP\Files\StorageInvalidException;
use OCP\Files\StorageNotAvailableException;

/**
 * Names the reason if the storage of a file does not answer.
 *
 * External storages and shares of other servers can fail at any access and in
 * every tool. The SDK turns an exception it does not know into "Error while
 * executing tool"; the assistant could then neither tell its user what happened
 * nor that a later attempt may succeed.
 */
class StorageAwareReferenceHandler implements ReferenceHandlerInterface {
	public function __construct(private readonly ReferenceHandlerInterface $inner) {
	}

	public function handle(ElementReference $reference, array $arguments): mixed {
		try {
			return $this->inner->handle($reference, $arguments);
		} catch (StorageNotAvailableException | StorageInvalidException $e) {
			// Nie der Text der Ausnahme: Er kann Rechner im eigenen Netz nennen
			$message = 'The storage of this item is temporarily not available, try again later.';
			throw $reference instanceof ToolReference
				? new ToolCallException($message, 0, $e)
				: new ResourceReadException($message, 0, $e);
		}
	}
}
